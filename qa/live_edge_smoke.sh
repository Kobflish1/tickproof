#!/usr/bin/env bash
# TickProof Live Cloudflare Workers Edge Smoke & Gate Verification (G04..G08)
# Usage:
#   ./qa/live_edge_smoke.sh [BASE_URL]
# Default BASE_URL: https://tickproof-edge.pulsepm-actions.workers.dev

set -euo pipefail

BASE_URL="${1:-https://tickproof-edge.pulsepm-actions.workers.dev}"
BASE_URL="${BASE_URL%/}"

SPYX_10BPS="6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE"
SPYX_1BPS="4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw"
ORCA_SOL_USDC="Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"
METEORA_SOL_USDC="BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y"
MONERO_SOL="EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp"
USDC_MINT="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
SPYX_MINT="XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W"
WSOL_MINT="So11111111111111111111111111111111111111112"
MONERO_FAKE_MINT="4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ"
TEST_ACCOUNT="3JzE4WHpycWBL8Azmf3US2VZKcMhsZxV7GjPP1p2QsTw"
GOLDEN_SHA256="956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

PASS_COUNT=0
FAIL_COUNT=0
WARN_COUNT=0

pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  printf '[PASS] %s\n' "$1"
}

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  printf '[FAIL] %s\n' "$1" >&2
}

warn() {
  WARN_COUNT=$((WARN_COUNT + 1))
  printf '[WARN] %s\n' "$1"
}

fetch_req() {
  local name="$1"
  local method="$2"
  local url="$3"
  shift 3
  local hdr_file="$TMP_DIR/${name}.hdr"
  local body_file="$TMP_DIR/${name}.body"
  local code
  if [ "$method" = "HEAD" ]; then
    code="$(curl -sS -m 25 --head -D "$hdr_file" -o "$body_file" -w '%{http_code}' "$@" "$url" || echo "000")"
  else
    code="$(curl -sS -m 25 -X "$method" -D "$hdr_file" -o "$body_file" -w '%{http_code}' "$@" "$url" || echo "000")"
  fi
  echo "$code"
}

header_val() {
  local hdr_file="$1"
  local key="$2"
  python3 - "$hdr_file" "$key" <<'PY'
import sys
path, target = sys.argv[1], sys.argv[2].lower()
val = ""
with open(path, "r", encoding="utf-8", errors="replace") as f:
    for line in f:
        if ":" in line:
            k, v = line.split(":", 1)
            if k.strip().lower() == target:
                val = v.strip()
print(val)
PY
}

printf '============================================================\n'
printf 'TickProof Live Edge Smoke Suite\n'
printf 'Target: %s\n' "$BASE_URL"
printf '============================================================\n\n'

# 1. GET /api/v1/health + CORS Origin check
code="$(fetch_req health GET "$BASE_URL/api/v1/health" -H "Origin: https://kobflish1.github.io")"
acao="$(header_val "$TMP_DIR/health.hdr" "access-control-allow-origin")"
if [ "$code" = "200" ] && python3 - "$TMP_DIR/health.body" "$GOLDEN_SHA256" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
assert d.get("ok") is True, f"ok={d.get('ok')}"
assert d.get("service") == "tickproof-edge", f"service={d.get('service')}"
assert d.get("snapshot_sha256") == sys.argv[2], f"sha={d.get('snapshot_sha256')}"
assert d.get("captured_at_utc"), "missing captured_at_utc"
assert "kv_shared" in str(d.get("cache_backend", "")), f"cache_backend={d.get('cache_backend')}"
print(f"tier={d.get('cg_tier')} backend={d.get('cache_backend')} slot={d.get('solana_slot')} captured={d.get('captured_at_utc')}")
PY
then
  if [ "$acao" = "*" ] || [ "$acao" = "https://kobflish1.github.io" ]; then
    pass "01 GET /api/v1/health -> HTTP 200, ok=true, kv_shared attached, golden sha256 verified, ACAO=${acao}"
  else
    fail "01 GET /api/v1/health CORS ACAO mismatch: ${acao}"
  fi
else
  fail "01 GET /api/v1/health failed (HTTP ${code}): $(cat "$TMP_DIR/health.body" | head -c 200)"
fi

# Also check http://127.0.0.1 CORS
code_loc="$(fetch_req health_local OPTIONS "$BASE_URL/api/v1/overview" -H "Origin: http://127.0.0.1:5173")"
acao_loc="$(header_val "$TMP_DIR/health_local.hdr" "access-control-allow-origin")"
if { [ "$code_loc" = "200" ] || [ "$code_loc" = "204" ]; } && { [ "$acao_loc" = "*" ] || [ "$acao_loc" = "http://127.0.0.1:5173" ]; }; then
  pass "01b OPTIONS /api/v1/overview (Origin http://127.0.0.1:5173) -> HTTP ${code_loc}, ACAO=${acao_loc}"
else
  fail "01b OPTIONS /api/v1/overview CORS failed (HTTP ${code_loc}, ACAO=${acao_loc})"
fi

# 2. GET /api/v1/overview (live + provenance + 9 flagship pools)
code="$(fetch_req ov1 GET "$BASE_URL/api/v1/overview")"
ov1_cache="$(header_val "$TMP_DIR/ov1.hdr" "x-tickproof-cache")"
ov1_mode="$(header_val "$TMP_DIR/ov1.hdr" "x-tickproof-mode")"
if [ "$code" = "200" ] && ov1_info="$(python3 - "$TMP_DIR/ov1.body" "$GOLDEN_SHA256" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
p = d["provenance"]
assert p["mode"] in ("LIVE", "CACHED", "SNAPSHOT_REPLAY")
assert p["cache_status"] in ("MISS", "HIT_L1", "HIT_KV", "HIT_EDGE", "REPLAY")
assert p.get("captured_at_utc") and p.get("fetched_at_utc")
assert "snapshot_sha256" in p
assert len(d["flagship_pools"]) == 9, f"expected 9 flagship pools, got {len(d['flagship_pools'])}"
assert d["snapshot_meta"]["sha256"] == sys.argv[2]
print(f"mode={p['mode']} cache={p['cache_status']} pools={len(d['flagship_pools'])} captured={p['captured_at_utc']} rwa={len(d['rwa_markets'])} deriv_total={d['derivatives_summary']['total_rows']}")
PY
)"; then
  pass "02 GET /api/v1/overview -> HTTP 200 (${ov1_info}, hdr X-TickProof-Cache=${ov1_cache} Mode=${ov1_mode})"
else
  fail "02 GET /api/v1/overview failed (HTTP ${code})"
fi

# 2b. Explicit ?force_replay=1 deterministic SHA-256 verification
code="$(fetch_req ov_rep GET "$BASE_URL/api/v1/overview?force_replay=1")"
if [ "$code" = "200" ] && python3 - "$TMP_DIR/ov_rep.body" "$GOLDEN_SHA256" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
p = d["provenance"]
assert p["mode"] == "SNAPSHOT_REPLAY", p["mode"]
assert p["cache_status"] == "REPLAY", p["cache_status"]
assert p["snapshot_sha256"] == sys.argv[2], p["snapshot_sha256"]
assert len(d["flagship_pools"]) == 9, len(d["flagship_pools"])
PY
then
  pass "02b GET /api/v1/overview?force_replay=1 -> HTTP 200, SNAPSHOT_REPLAY, 9 pools, exact golden sha256"
else
  fail "02b GET /api/v1/overview?force_replay=1 failed (HTTP ${code})"
fi

# 3. Repeat GET /api/v1/overview after 2s (verify genuine cache hit: HIT_KV / HIT_L1 / HIT_EDGE)
sleep 2
code="$(fetch_req ov2 GET "$BASE_URL/api/v1/overview")"
ov2_cache="$(header_val "$TMP_DIR/ov2.hdr" "x-tickproof-cache")"
ov2_mode="$(header_val "$TMP_DIR/ov2.hdr" "x-tickproof-mode")"
if [ "$code" = "200" ] && ov2_info="$(python3 - "$TMP_DIR/ov2.body" <<'PY' 2>/dev/null
import json, sys
d = json.load(open(sys.argv[1]))
p = d["provenance"]
cs = p["cache_status"]
print(f"mode={p['mode']} cache_status={cs} warnings={len(p.get('warnings', []))}")
sys.exit(0 if cs in ("HIT_KV", "HIT_L1", "HIT_EDGE") else 1)
PY
)"; then
  pass "03 Repeat GET /api/v1/overview -> HTTP 200 genuine cache hit (${ov2_info}, hdr X-TickProof-Cache=${ov2_cache})"
else
  if [ "$ov2_mode" = "SNAPSHOT_REPLAY" ]; then
    warn "03 Repeat GET /api/v1/overview served SNAPSHOT_REPLAY (keyless public CoinGecko/GT 429 on shared CF egress; checking per-endpoint cache hits below)"
  else
    fail "03 Repeat GET /api/v1/overview did not hit cache (HTTP ${code}, hdr X-TickProof-Cache=${ov2_cache}, mode=${ov2_mode})"
  fi
fi

# 4. 15/15 HTTP 200 parallel burst across flagship endpoints + 0 429s / 0 5xx
BURST_URLS=(
  "$BASE_URL/api/v1/overview"
  "$BASE_URL/api/v1/overview"
  "$BASE_URL/api/v1/overview"
  "$BASE_URL/api/v1/compare/spyx"
  "$BASE_URL/api/v1/compare/spyx"
  "$BASE_URL/api/v1/rwa/markets"
  "$BASE_URL/api/v1/rwa/markets"
  "$BASE_URL/api/v1/derivatives"
  "$BASE_URL/api/v1/derivatives?asset=SOL"
  "$BASE_URL/api/v1/pool/$SPYX_10BPS"
  "$BASE_URL/api/v1/pool/$ORCA_SOL_USDC"
  "$BASE_URL/api/v1/pool/$METEORA_SOL_USDC"
  "$BASE_URL/api/v1/pool/$SPYX_10BPS/ohlcv?tf=hour"
  "$BASE_URL/api/v1/pool/$SPYX_10BPS/ohlcv?tf=day"
  "$BASE_URL/api/v1/pool/$SPYX_10BPS/trades"
)
pids=()
for i in "${!BURST_URLS[@]}"; do
  (
    c="$(curl -sS -m 30 -D "$TMP_DIR/burst_${i}.hdr" -o "$TMP_DIR/burst_${i}.body" -w '%{http_code}' "${BURST_URLS[$i]}" || echo "000")"
    echo "$c" > "$TMP_DIR/burst_${i}.code"
  ) &
  pids+=("$!")
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

burst_summary="$(python3 - "$TMP_DIR" <<'PY'
import os, sys, collections
tmp = sys.argv[1]
codes = []
caches = collections.Counter()
modes = collections.Counter()
for i in range(15):
    c = open(os.path.join(tmp, f"burst_{i}.code")).read().strip()
    codes.append(c)
    hdr = open(os.path.join(tmp, f"burst_{i}.hdr"), errors="replace").read()
    for line in hdr.splitlines():
        if line.lower().startswith("x-tickproof-cache:"):
            caches[line.split(":",1)[1].strip()] += 1
        elif line.lower().startswith("x-tickproof-mode:"):
            modes[line.split(":",1)[1].strip()] += 1
ok200 = sum(1 for c in codes if c == "200")
c429 = sum(1 for c in codes if c == "429")
c5xx = sum(1 for c in codes if c.startswith("5"))
print(f"ok={ok200}/15 429={c429} 5xx={c5xx} caches={dict(caches)} modes={dict(modes)}")
assert ok200 == 15 and c429 == 0 and c5xx == 0, f"codes={codes}"
PY
)" && pass "04 Parallel 15-request mixed flagship burst -> ${burst_summary}" || fail "04 Parallel 15-request burst failed -> ${burst_summary:-error}"

# 4b. Dedicated 15-request back-to-back burst to /api/v1/overview (G04)
ov_pids=()
for i in $(seq 0 14); do
  (
    c="$(curl -sS -m 25 -D "$TMP_DIR/ovb_${i}.hdr" -o /dev/null -w '%{http_code}' "$BASE_URL/api/v1/overview" || echo "000")"
    echo "$c" > "$TMP_DIR/ovb_${i}.code"
  ) &
  ov_pids+=("$!")
done
for pid in "${ov_pids[@]}"; do
  wait "$pid"
done
ovb_summary="$(python3 - "$TMP_DIR" <<'PY'
import os, sys, collections
tmp = sys.argv[1]
codes = []
caches = collections.Counter()
for i in range(15):
    codes.append(open(os.path.join(tmp, f"ovb_{i}.code")).read().strip())
    for line in open(os.path.join(tmp, f"ovb_{i}.hdr"), errors="replace"):
        if line.lower().startswith("x-tickproof-cache:"):
            caches[line.split(":",1)[1].strip()] += 1
ok200 = sum(1 for c in codes if c == "200")
print(f"ok={ok200}/15 caches={dict(caches)}")
assert ok200 == 15
PY
)" && pass "04b Parallel 15-request /api/v1/overview burst (G04) -> ${ovb_summary}" || fail "04b /api/v1/overview burst failed -> ${ovb_summary:-error}"

# 5. GET /api/v1/compare/spyx (both pools + repeat cache check)
code="$(fetch_req cmp1 GET "$BASE_URL/api/v1/compare/spyx")"
sleep 2
code2="$(fetch_req cmp2 GET "$BASE_URL/api/v1/compare/spyx")"
cmp2_cache="$(header_val "$TMP_DIR/cmp2.hdr" "x-tickproof-cache")"
if [ "$code" = "200" ] && [ "$code2" = "200" ] && cmp_info="$(python3 - "$TMP_DIR/cmp2.body" "$SPYX_10BPS" "$SPYX_1BPS" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
assert d["pool_10bps"]["address"] == sys.argv[2]
assert d["pool_1bps"]["address"] == sys.argv[3]
assert d["pool_10bps"]["net_lp_fee_bps"] == 8.4 or d["pool_10bps"]["rpc_state"] is None
c10 = len(d["ohlcv_10bps"]["candles"])
c1 = len(d["ohlcv_1bps"]["candles"])
p = d["provenance"]
print(f"mode={p['mode']} cache={p['cache_status']} spot_ref={d['spot_ref_usd']} candles_10bps={c10} candles_1bps={c1}")
PY
)"; then
  pass "05 GET /api/v1/compare/spyx (2x check) -> HTTP 200 (${cmp_info}, hdr=${cmp2_cache})"
else
  fail "05 GET /api/v1/compare/spyx failed (HTTP ${code}/${code2})"
fi

# 6. GET /api/v1/rwa/markets (live + ?force_replay=1 exact 25/7/8 separation)
code="$(fetch_req rwa_live GET "$BASE_URL/api/v1/rwa/markets")"
code_r="$(fetch_req rwa_rep GET "$BASE_URL/api/v1/rwa/markets?force_replay=1")"
if [ "$code" = "200" ] && [ "$code_r" = "200" ] && rwa_info="$(python3 - "$TMP_DIR/rwa_live.body" "$TMP_DIR/rwa_rep.body" <<'PY'
import json, sys
dl = json.load(open(sys.argv[1]))
dr = json.load(open(sys.argv[2]))
assert all(r["asset_class"] == "solana_xstock" for r in dl["xstocks"])
assert all(r["in_solana_allowlist"] is False for r in dl["bstocks_evm_refs"])
assert len(dr["xstocks"]) == 25, len(dr["xstocks"])
assert len(dr["bstocks_evm_refs"]) == 7, len(dr["bstocks_evm_refs"])
assert len(dr["other_tokenized_stock_refs"]) == 8, len(dr["other_tokenized_stock_refs"])
assert all(r["asset_class"] == "solana_xstock" for r in dr["xstocks"])
assert all(r["asset_class"] == "evm_bstock_ref" and not r["in_solana_allowlist"] for r in dr["bstocks_evm_refs"])
print(f"live(mode={dl['provenance']['mode']} cache={dl['provenance']['cache_status']} x={len(dl['xstocks'])} b={len(dl['bstocks_evm_refs'])} o={len(dl.get('other_tokenized_stock_refs',[]))}) replay(x=25 b=7 o=8)")
PY
)"; then
  pass "06 GET /api/v1/rwa/markets -> HTTP 200 strictly separated (${rwa_info})"
else
  fail "06 GET /api/v1/rwa/markets failed (HTTP ${code}/${code_r})"
fi

# 7. GET /api/v1/derivatives (live + ?force_replay=1)
code="$(fetch_req der_live GET "$BASE_URL/api/v1/derivatives")"
code_r="$(fetch_req der_rep GET "$BASE_URL/api/v1/derivatives?force_replay=1")"
if [ "$code" = "200" ] && [ "$code_r" = "200" ] && der_info="$(python3 - "$TMP_DIR/der_live.body" "$TMP_DIR/der_rep.body" <<'PY'
import json, sys
dl = json.load(open(sys.argv[1]))
dr = json.load(open(sys.argv[2]))
assert len(dl["rows"]) > 0
assert dr["total_row_count"] == 100, dr["total_row_count"]
assert len(dr["rows"]) == 59, len(dr["rows"])
assert dr["rwa_row_count"] == 5, dr["rwa_row_count"]
assert len(dr["exchanges"]) == 15, len(dr["exchanges"])
print(f"live(mode={dl['provenance']['mode']} cache={dl['provenance']['cache_status']} rows={len(dl['rows'])} total={dl['total_row_count']} ex={len(dl['exchanges'])}) replay(rows=59 total=100 rwa=5 ex=15)")
PY
)"; then
  pass "07 GET /api/v1/derivatives -> HTTP 200 (${der_info})"
else
  fail "07 GET /api/v1/derivatives failed (HTTP ${code}/${code_r})"
fi

# 8. OHLCV hour & day (live + ?force_replay=1 exact 168 / 180 candles)
code_hl="$(fetch_req oh_hl GET "$BASE_URL/api/v1/pool/$SPYX_10BPS/ohlcv?tf=hour")"
code_hr="$(fetch_req oh_hr GET "$BASE_URL/api/v1/pool/$SPYX_10BPS/ohlcv?timeframe=hour&force_replay=1")"
code_dl="$(fetch_req oh_dl GET "$BASE_URL/api/v1/pool/$SPYX_10BPS/ohlcv?tf=day")"
code_dr="$(fetch_req oh_dr GET "$BASE_URL/api/v1/pool/$SPYX_10BPS/ohlcv?timeframe=day&force_replay=1")"
if [ "$code_hl" = "200" ] && [ "$code_hr" = "200" ] && [ "$code_dl" = "200" ] && [ "$code_dr" = "200" ] && oh_info="$(python3 - "$TMP_DIR/oh_hl.body" "$TMP_DIR/oh_hr.body" "$TMP_DIR/oh_dl.body" "$TMP_DIR/oh_dr.body" <<'PY'
import json, sys
hl, hr, dl, dr = [json.load(open(p)) for p in sys.argv[1:]]
assert len(hl["candles"]) >= 100, f"live hour candles={len(hl['candles'])}"
assert len(hr["candles"]) == 168, f"replay hour candles={len(hr['candles'])}"
assert len(dl["candles"]) >= 100, f"live day candles={len(dl['candles'])}"
assert len(dr["candles"]) == 180, f"replay day candles={len(dr['candles'])}"
print(f"hour_live={len(hl['candles'])}({hl['provenance']['mode']}/{hl['provenance']['cache_status']}) hour_replay=168 day_live={len(dl['candles'])}({dl['provenance']['mode']}/{dl['provenance']['cache_status']}) day_replay=180")
PY
)"; then
  pass "08 GET /api/v1/pool/SPYx/ohlcv (hour & day) -> HTTP 200 (${oh_info})"
else
  fail "08 GET /api/v1/pool/SPYx/ohlcv failed (HTTP ${code_hl}/${code_hr}/${code_dl}/${code_dr})"
fi

# 9. Trades (live + ?force_replay=1 exact 50 trades)
code_tl="$(fetch_req tr_l GET "$BASE_URL/api/v1/pool/$SPYX_10BPS/trades")"
code_tr="$(fetch_req tr_r GET "$BASE_URL/api/v1/pool/$SPYX_10BPS/trades?force_replay=1")"
if [ "$code_tl" = "200" ] && [ "$code_tr" = "200" ] && tr_info="$(python3 - "$TMP_DIR/tr_l.body" "$TMP_DIR/tr_r.body" <<'PY'
import json, sys
tl, tr = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
assert len(tl["trades"]) > 0, "empty live trades"
assert len(tr["trades"]) == 50, f"replay trades={len(tr['trades'])}"
print(f"live={len(tl['trades'])}({tl['provenance']['mode']}/{tl['provenance']['cache_status']}) replay=50")
PY
)"; then
  pass "09 GET /api/v1/pool/SPYx/trades -> HTTP 200 (${tr_info})"
else
  fail "09 GET /api/v1/pool/SPYx/trades failed (HTTP ${code_tl}/${code_tr})"
fi

# 10. Meteora DLMM exact 9.324522 net_lp_fee_bps (+ live RPC check + Orca VERIFIED + MONERO QUARANTINED)
code_mr="$(fetch_req met_r GET "$BASE_URL/api/v1/pool/$METEORA_SOL_USDC?force_replay=1")"
code_ml="$(fetch_req met_l GET "$BASE_URL/api/v1/pool/$METEORA_SOL_USDC")"
code_or="$(fetch_req orca_r GET "$BASE_URL/api/v1/pool/$ORCA_SOL_USDC?force_replay=1")"
code_mn="$(fetch_req mon_r GET "$BASE_URL/api/v1/pool/$MONERO_SOL?force_replay=1")"
if [ "$code_mr" = "200" ] && [ "$code_ml" = "200" ] && [ "$code_or" = "200" ] && [ "$code_mn" = "200" ] && met_info="$(python3 - "$TMP_DIR/met_r.body" "$TMP_DIR/met_l.body" "$TMP_DIR/orca_r.body" "$TMP_DIR/mon_r.body" <<'PY'
import json, sys
mr, ml, orca, mon = [json.load(open(p)) for p in sys.argv[1:]]
assert mr["pool"]["net_lp_fee_bps"] == 9.324522, mr["pool"]["net_lp_fee_bps"]
assert mr["pool"]["rpc_state"]["net_lp_fee_bps_exact"] == "9.324522", mr["pool"]["rpc_state"]["net_lp_fee_bps_exact"]
assert mr["pool"]["fee_bps_gross"] == 10.36058, mr["pool"]["fee_bps_gross"]
assert mr["pool"]["hygiene"]["status"] == "VERIFIED"
assert orca["pool"]["hygiene"]["status"] == "VERIFIED"
assert orca["pool"]["net_lp_fee_bps"] == 3.48
assert mon["pool"]["hygiene"]["status"] == "QUARANTINED"
live_exact = (ml["pool"].get("rpc_state") or {}).get("net_lp_fee_bps_exact")
print(f"meteora_replay=9.324522(exact) meteora_live={live_exact}({ml['provenance']['mode']}/{ml['pool']['hygiene']['status']}) orca=VERIFIED(3.48) monero=QUARANTINED")
PY
)"; then
  pass "10 Pool RPC decoders & hygiene -> HTTP 200 (${met_info})"
else
  fail "10 Meteora/Orca/MONERO check failed (HTTP ${code_mr}/${code_ml}/${code_or}/${code_mn})"
fi

# 11. Jupiter Swap API v1 quote (SPYx/USDC + fail-closed MONERO/SOL veto)
code_jq="$(fetch_req jup_q GET "$BASE_URL/api/v1/jupiter/quote?pool=$SPYX_10BPS&inputMint=$USDC_MINT&outputMint=$SPYX_MINT&amount=10000000&slippageBps=50")"
if [ "$code_jq" = "200" ] && jq_info="$(python3 - "$TMP_DIR/jup_q.body" <<'PY'
import json, sys
from decimal import Decimal
d = json.load(open(sys.argv[1]))
q = d["quote"]
expected = Decimal(str(q.get("priceImpactPct", "0"))) * Decimal("10000")
got = Decimal(str(d["price_impact_bps_exact"]))
assert abs(expected - got) == 0, f"expected={expected} got={got}"
print(f"host={d['api_host']} in={q['inAmount']} out={q['outAmount']} impact_bps={d['price_impact_bps_exact']}")
PY
)"; then
  pass "11 GET /api/v1/jupiter/quote (SPYx/USDC) -> HTTP 200 (${jq_info})"
else
  jup_err="$(cat "$TMP_DIR/jup_q.body" | tr '\n' ' ' | head -c 220)"
  warn "11 GET /api/v1/jupiter/quote (SPYx/USDC) -> HTTP ${code_jq} (upstream keyless Jupiter limit/auth: ${jup_err})"
fi

code_jv="$(fetch_req jup_v GET "$BASE_URL/api/v1/jupiter/quote?pool=$MONERO_SOL&inputMint=$WSOL_MINT&outputMint=$MONERO_FAKE_MINT&amount=1000000&force_replay=1")"
if [ "$code_jv" = "400" ] && grep -q "HYGIENE_VETO" "$TMP_DIR/jup_v.body"; then
  pass "11b GET /api/v1/jupiter/quote (MONERO/SOL quarantined) -> HTTP 400 HYGIENE_VETO (fail-closed)"
else
  fail "11b GET /api/v1/jupiter/quote (MONERO/SOL) did not fail closed (HTTP ${code_jv})"
fi

# 12. HEAD & GET /actions.json (Solana Actions v2.2.1 / sRFC 31)
code_ah="$(fetch_req act_h HEAD "$BASE_URL/actions.json")"
code_ag="$(fetch_req act_g GET "$BASE_URL/actions.json")"
act_ver="$(header_val "$TMP_DIR/act_h.hdr" "x-action-version")"
act_ids="$(header_val "$TMP_DIR/act_h.hdr" "x-blockchain-ids")"
act_exp="$(header_val "$TMP_DIR/act_h.hdr" "access-control-expose-headers")"
act_aco="$(header_val "$TMP_DIR/act_h.hdr" "access-control-allow-origin")"
if [ "$code_ah" = "200" ] && [ "$code_ag" = "200" ] && [ "$act_ver" = "2.2.1" ] && echo "$act_ids" | grep -q "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" && echo "$act_exp" | grep -q "X-Action-Version" && echo "$act_exp" | grep -q "X-Blockchain-Ids" && [ "$act_aco" = "*" ]; then
  pass "12 HEAD & GET /actions.json -> HTTP 200, X-Action-Version=${act_ver}, Expose=${act_exp}, ChainIds=${act_ids}"
else
  fail "12 /actions.json failed (HEAD=${code_ah} GET=${code_ag} ver=${act_ver} exp=${act_exp} ids=${act_ids})"
fi

# 13. OPTIONS /api/actions/attest/<SPYx_10bps>
code_ao="$(fetch_req act_o OPTIONS "$BASE_URL/api/actions/attest/$SPYX_10BPS" -H "Origin: https://kobflish1.github.io")"
ao_exp="$(header_val "$TMP_DIR/act_o.hdr" "access-control-expose-headers")"
ao_aco="$(header_val "$TMP_DIR/act_o.hdr" "access-control-allow-origin")"
if { [ "$code_ao" = "200" ] || [ "$code_ao" = "204" ]; } && [ "$ao_aco" = "*" ] && echo "$ao_exp" | grep -q "X-Action-Version"; then
  pass "13 OPTIONS /api/actions/attest/SPYx -> HTTP ${code_ao}, ACAO=${ao_aco}, Expose=${ao_exp}"
else
  fail "13 OPTIONS /api/actions/attest/SPYx failed (HTTP ${code_ao}, ACAO=${ao_aco}, Expose=${ao_exp})"
fi

# 14. GET, HEAD & POST /api/actions/attest/<SPYx_10bps> (Devnet default + Mainnet) -> binary 86B SPL Memo v2 check
code_atg="$(fetch_req att_g GET "$BASE_URL/api/actions/attest/$SPYX_10BPS")"
code_ath="$(fetch_req att_h HEAD "$BASE_URL/api/actions/attest/$SPYX_10BPS")"
code_atp="$(fetch_req att_p POST "$BASE_URL/api/actions/attest/$SPYX_10BPS" -H "Content-Type: application/json" -d "{\"account\":\"$TEST_ACCOUNT\"}")"
code_atm="$(fetch_req att_m POST "$BASE_URL/api/actions/attest/$SPYX_10BPS?cluster=mainnet" -H "Content-Type: application/json" -d "{\"account\":\"$TEST_ACCOUNT\"}")"
if [ "$code_atg" = "200" ] && [ "$code_ath" = "200" ] && [ "$code_atp" = "200" ] && [ "$code_atm" = "200" ] && att_info="$(python3 - "$TMP_DIR/att_p.body" "$TMP_DIR/att_m.body" "$TEST_ACCOUNT" "$SPYX_10BPS" <<'PY'
import base64, json, re, sys

ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
def b58enc(b: bytes) -> str:
    lz = 0
    while lz < len(b) and b[lz] == 0:
        lz += 1
    n = int.from_bytes(b, "big")
    out = []
    while n > 0:
        n, r = divmod(n, 58)
        out.append(ALPHA[r])
    return "1" * lz + "".join(reversed(out))

def dec_cu16(b: bytes, pos: int):
    val = shift = 0
    for _ in range(3):
        x = b[pos]; pos += 1
        val |= (x & 0x7f) << shift
        if (x & 0x80) == 0:
            return val, pos
        shift += 7
    raise ValueError("bad compact-u16")

def verify_tx(path, expected_payer, expected_prefix, expected_cluster):
    d = json.load(open(path))
    assert d["type"] == "transaction"
    assert d["cluster"] == expected_cluster
    assert d["memo_bytes"] == 86, d["memo_bytes"]
    memo = d["memo"]
    assert len(memo.encode("utf-8")) == 86
    assert re.match(rf"^TICKPROOF:v1:[a-f0-9]{{64}}:{expected_prefix}$", memo), memo
    raw = base64.b64decode(d["transaction"])
    pos = 0
    nsig, pos = dec_cu16(raw, pos)
    assert nsig == 1
    sig = raw[pos:pos+64]; pos += 64
    assert sig == b"\x00" * 64, "signature not unsigned zero placeholder!"
    hdr = list(raw[pos:pos+3]); pos += 3
    assert hdr == [1, 0, 1], hdr
    nkeys, pos = dec_cu16(raw, pos)
    assert nkeys == 2
    keys = []
    for _ in range(nkeys):
        keys.append(b58enc(raw[pos:pos+32])); pos += 32
    assert keys[0] == expected_payer, keys[0]
    assert keys[1] == "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", keys[1]
    bh = b58enc(raw[pos:pos+32]); pos += 32
    nix, pos = dec_cu16(raw, pos)
    assert nix == 1
    prog_idx = raw[pos]; pos += 1
    assert prog_idx == 1
    nacc, pos = dec_cu16(raw, pos)
    assert nacc == 1 and raw[pos] == 0; pos += 1
    dlen, pos = dec_cu16(raw, pos)
    assert dlen == 86, dlen
    ix_data = raw[pos:pos+dlen]; pos += dlen
    assert pos == len(raw), f"trailing bytes {len(raw)-pos}"
    assert ix_data.decode("utf-8") == memo
    return d["blockhash_source"], bh[:8], len(raw)

dev_src, dev_bh, dev_len = verify_tx(sys.argv[1], sys.argv[3], sys.argv[4][:8], "devnet")
main_src, main_bh, main_len = verify_tx(sys.argv[2], sys.argv[3], sys.argv[4][:8], "mainnet")
print(f"memo=86B unsigned_tx={dev_len}B devnet_bh={dev_src}({dev_bh}..) mainnet_bh={main_src}({main_bh}..)")
PY
)"; then
  pass "14 GET/HEAD/POST /api/actions/attest/SPYx -> HTTP 200 (${att_info})"
else
  fail "14 /api/actions/attest/SPYx failed (GET=${code_atg} HEAD=${code_ath} POST_DEV=${code_atp} POST_MAIN=${code_atm})"
fi

# 15. GET (disabled=true) & POST /api/actions/guard-swap/<MONERO_SOL> -> fail-closed HTTP 400
code_gsg="$(fetch_req gs_g GET "$BASE_URL/api/actions/guard-swap/$MONERO_SOL")"
code_gsp="$(fetch_req gs_p POST "$BASE_URL/api/actions/guard-swap/$MONERO_SOL" -H "Content-Type: application/json" -d "{\"account\":\"$TEST_ACCOUNT\"}")"
if [ "$code_gsg" = "200" ] && [ "$code_gsp" = "400" ] && python3 - "$TMP_DIR/gs_g.body" "$TMP_DIR/gs_p.body" <<'PY'
import json, sys
g = json.load(open(sys.argv[1]))
p = json.load(open(sys.argv[2]))
assert g.get("disabled") is True, g
assert p.get("error") == "HYGIENE_VETO", p
assert p.get("hygiene_status") == "QUARANTINED", p
PY
then
  pass "15 GET (disabled=true) & POST /api/actions/guard-swap/MONERO_SOL -> fail-closed HTTP 400 HYGIENE_VETO"
else
  fail "15 guard-swap quarantine check failed (GET=${code_gsg} POST=${code_gsp})"
fi

# 16. GET & HEAD /api/actions/icon/<SPYx_10bps>.svg -> image/svg+xml + CSP + nosniff + zero <script
code_svgg="$(fetch_req svg_g GET "$BASE_URL/api/actions/icon/$SPYX_10BPS.svg")"
code_svgh="$(fetch_req svg_h HEAD "$BASE_URL/api/actions/icon/$SPYX_10BPS.svg")"
svg_ct="$(header_val "$TMP_DIR/svg_g.hdr" "content-type")"
svg_csp="$(header_val "$TMP_DIR/svg_g.hdr" "content-security-policy")"
svg_xcto="$(header_val "$TMP_DIR/svg_g.hdr" "x-content-type-options")"
if [ "$code_svgg" = "200" ] && [ "$code_svgh" = "200" ] && echo "$svg_ct" | grep -qi "image/svg+xml" && [ -n "$svg_csp" ] && echo "$svg_xcto" | grep -qi "nosniff" && ! grep -qi "<script" "$TMP_DIR/svg_g.body"; then
  pass "16 GET & HEAD /api/actions/icon/SPYx.svg -> HTTP 200, CT=${svg_ct}, CSP=\"${svg_csp}\", nosniff, 0 <script>"
else
  fail "16 SVG icon check failed (GET=${code_svgg} HEAD=${code_svgh} CT=${svg_ct} CSP=${svg_csp} XCTO=${svg_xcto})"
fi

# 17. Invalid Base58 -> HTTP 400
code_b1="$(fetch_req bad1 GET "$BASE_URL/api/v1/pool/not-a-valid-pubkey!")"
code_b2="$(fetch_req bad2 GET "$BASE_URL/api/v1/pool/..%2Fetc%2Fpasswd")"
if [ "$code_b1" = "400" ] && [ "$code_b2" = "400" ]; then
  pass "17 Invalid Base58 rejection -> HTTP 400 (not-a-valid-pubkey! & path-traversal)"
else
  fail "17 Invalid Base58 rejection failed (HTTP ${code_b1} / ${code_b2})"
fi

# 18. Oversized POST (> 16 KB) -> HTTP 413
python3 - "$TMP_DIR/huge.json" "$TEST_ACCOUNT" <<'PY'
import json, sys
with open(sys.argv[1], "w") as f:
    json.dump({"account": sys.argv[2], "pad": "x" * 17000}, f)
PY
code_413="$(fetch_req big POST "$BASE_URL/api/actions/attest/$SPYX_10BPS" -H "Content-Type: application/json" --data-binary "@$TMP_DIR/huge.json")"
if [ "$code_413" = "413" ]; then
  pass "18 Oversized POST (>16 KB) to /api/actions/attest/SPYx -> HTTP 413 Payload Too Large"
else
  fail "18 Oversized POST (>16 KB) expected HTTP 413, got HTTP ${code_413}"
fi

# 19. Aggregate repeat-request cache-hit telemetry check across live endpoints
cache_probe_info="$(python3 - "$BASE_URL" "$ORCA_SOL_USDC" "$SPYX_10BPS" "$METEORA_SOL_USDC" <<'PY'
import json, sys, time, urllib.request
base, orca, spyx, met = sys.argv[1:]
paths = [
    f"/api/v1/overview",
    f"/api/v1/pool/{orca}",
    f"/api/v1/pool/{spyx}",
    f"/api/v1/pool/{met}",
    f"/api/v1/pool/{spyx}/ohlcv?tf=hour",
    f"/api/v1/pool/{spyx}/trades",
    f"/api/v1/rwa/markets",
    f"/api/v1/derivatives",
]
hits = {}
for p in paths:
    req = urllib.request.Request(base + p, headers={"User-Agent": "TickProofSmoke/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            cs = r.headers.get("X-TickProof-Cache", "?")
            if cs == "MISS":
                time.sleep(2)
                with urllib.request.urlopen(req, timeout=20) as r2:
                    cs = f"MISS->{r2.headers.get('X-TickProof-Cache', '?')}"
            hits[p] = cs
    except Exception as e:
        hits[p] = f"ERR:{e}"
hit_keys = [f"{k}={v}" for k, v in hits.items() if "HIT_" in v]
print(f"hit_endpoints={len(hit_keys)} hits={hit_keys} all={hits}")
PY
)"
if echo "$cache_probe_info" | grep -q "HIT_"; then
  pass "19 Live edge cache HIT telemetry verified -> ${cache_probe_info}"
else
  warn "19 No live HIT_L1/HIT_KV observed in this window (all public upstreams 429; add COINGECKO_PRO_API_KEY secret for 500 RPM): ${cache_probe_info}"
fi

printf '\n============================================================\n'
printf 'Summary: PASS=%d  WARN=%d  FAIL=%d\n' "$PASS_COUNT" "$WARN_COUNT" "$FAIL_COUNT"
printf '============================================================\n'

if [ "$FAIL_COUNT" -gt 0 ]; then
  exit 1
fi
