"""TickProof independent exact Decimal(prec=50) reference oracle.

Pure Python standard-library implementation used to cross-verify `@tickproof/quant`
(`packages/quant/dist/index.js`) to |diff| <= 1e-12 across every core identity (G01, G03, CP-01..CP-10).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_EVEN, getcontext
import hashlib
import json
from typing import Any, Dict, List, Optional, Sequence, Tuple

getcontext().prec = 50
getcontext().rounding = ROUND_HALF_EVEN

D = Decimal
ZERO = D("0")
ONE = D("1")
TWO = D("2")
FOUR = D("4")
TEN = D("10")
HUNDRED = D("100")
BPS_SCALE = D("10000")
PPM_SCALE = D("1000000")
Q64 = D(1 << 64)
METEORA_FEE_PRECISION = D("1000000000")
METEORA_MAX_FEE_RATE = 100_000_000
METEORA_VAR_DIVISOR = 100_000_000_000
METEORA_BPS_SCALE = D("100000")

NYSE_WEEKEND_CLOSURE_HOURS = D("65.5")
Z_95 = D("1.6448536269514722")
Z_99 = D("2.3263478740408408")
ES_MULT_95 = D("2.062712807897194")
ES_MULT_99 = D("2.6652142203458056")

SPL_MEMO_V2_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"

CANONICAL_WSOL_MINT = "So11111111111111111111111111111111111111112"
CANONICAL_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
CANONICAL_USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"


def to_dec(val: Any) -> Decimal:
    if isinstance(val, Decimal):
        if not val.is_finite():
            raise ValueError("Non-finite Decimal")
        return val
    if isinstance(val, bool):
        raise TypeError("bool is not a numeric value")
    if isinstance(val, int):
        return D(val)
    if isinstance(val, str):
        parsed = D(val.strip())
        if not parsed.is_finite():
            raise ValueError(f"Non-finite numeric string: {val}")
        return parsed
    if isinstance(val, float):
        parsed = D(str(val))
        if not parsed.is_finite():
            raise ValueError(f"Non-finite float: {val}")
        return parsed
    raise TypeError(f"Unsupported type: {type(val)}")


# ---------------------------------------------------------------------------
# CLMM & CPMM Exact Math
# ---------------------------------------------------------------------------

def sqrt_price_x64_to_human_price(
    sqrt_price_x64: int | str,
    d0: int,
    d1: int,
    invert: bool = False,
) -> Decimal:
    raw = int(sqrt_price_x64)
    if raw <= 0:
        raise ValueError("sqrt_price_x64 must be positive")
    ratio = D(raw) / Q64
    p0_in_1 = ratio * ratio * (TEN ** (d0 - d1))
    return (ONE / p0_in_1) if invert else p0_in_1


def liquidity_scale_factor(d0: int, d1: int) -> Decimal:
    if d0 < 0 or d1 < 0:
        raise ValueError("decimals must be non-negative")
    half, rem = divmod(d0 + d1, 2)
    base = TEN ** half
    return base * TEN.sqrt() if rem == 1 else base


def pool_liquidity_raw_to_human(raw_l: int | str, d0: int, d1: int) -> Decimal:
    val = int(raw_l)
    if val < 0:
        raise ValueError("raw_l must be non-negative")
    return D(val) / liquidity_scale_factor(d0, d1)


def clmm_liquidity_from_usd(v0: Any, s0: Any, sa: Any, sb: Any) -> Decimal:
    v, s, a, b = to_dec(v0), to_dec(s0), to_dec(sa), to_dec(sb)
    if v < ZERO or s <= ZERO or a <= ZERO or b <= a:
        raise ValueError("Invalid CLMM parameters")
    if v == ZERO:
        return ZERO
    if s <= a:
        return (v * a * b) / (s * s * (b - a))
    if s >= b:
        return v / (b - a)
    return (v * b) / (TWO * s * b - s * s - a * b)


def clmm_capital_efficiency(s0: Any, sa: Any, sb: Any) -> Decimal:
    s, a, b = to_dec(s0), to_dec(sa), to_dec(sb)
    if s <= ZERO or a <= ZERO or b <= a:
        raise ValueError("Invalid CLMM range")
    if s <= a or s >= b:
        return ZERO
    return (TWO * s) / (TWO * s - (s * s) / b - a)


def clmm_reserves(liq: Any, s: Any, sa: Any, sb: Any) -> Tuple[Decimal, Decimal]:
    l, sc, a, b = to_dec(liq), to_dec(s), to_dec(sa), to_dec(sb)
    if l < ZERO or sc < ZERO or a <= ZERO or b <= a:
        raise ValueError("Invalid reserve inputs")
    if sc <= a:
        return l * (ONE / a - ONE / b), ZERO
    if sc >= b:
        return ZERO, l * (b - a)
    return l * (ONE / sc - ONE / b), l * (sc - a)


def clmm_value_and_il(
    liq: Any, s0: Any, s1: Any, sa: Any, sb: Any
) -> Dict[str, Any]:
    l, s_start, s_end, a, b = to_dec(liq), to_dec(s0), to_dec(s1), to_dec(sa), to_dec(sb)
    x0, y0 = clmm_reserves(l, s_start, a, b)
    x1, y1 = clmm_reserves(l, s_end, a, b)
    p0 = s_start * s_start
    p1 = s_end * s_end
    v0 = x0 * p0 + y0
    v_lp = x1 * p1 + y1
    v_hodl = x0 * p1 + y0
    is_dead = v0 > ZERO and s_end == ZERO and v_lp == ZERO
    if v_hodl == ZERO:
        il_usd = ZERO
        il_rel = ZERO
    else:
        il_usd = v_lp - v_hodl
        il_rel = il_usd / v_hodl
    if v0 == ZERO:
        total_ret_pct = ZERO
    elif is_dead:
        total_ret_pct = D("-100")
    else:
        total_ret_pct = ((v_lp - v0) / v0) * HUNDRED
    return {
        "v0": v0,
        "v_lp": v_lp,
        "v_hodl": v_hodl,
        "il_usd": il_usd,
        "il_rel": il_rel,
        "il_pct": il_rel * HUNDRED,
        "total_return_pct": total_ret_pct,
        "is_dead_pool": is_dead,
    }


def clmm_delta_gamma(liq: Any, s: Any, sa: Any, sb: Any) -> Tuple[Decimal, Decimal, bool]:
    l, sc, a, b = to_dec(liq), to_dec(s), to_dec(sa), to_dec(sb)
    if l < ZERO or sc <= ZERO or a <= ZERO or b <= a:
        raise ValueError("Invalid CLMM delta/gamma params")
    if sc <= a:
        return l * (ONE / a - ONE / b), ZERO, False
    if sc >= b:
        return ZERO, ZERO, False
    delta = l * (ONE / sc - ONE / b)
    gamma = -l / (TWO * sc * sc * sc)
    return delta, gamma, True


def clmm_single_tick_swap_raw(
    l_raw: int | str,
    s_raw: Any,
    amount_in_raw: int | str,
    fee_rate: Any,
    zero_for_one: bool,
    vault_out_raw: int | str,
) -> Dict[str, Any]:
    l = D(int(l_raw))
    amt = D(int(amount_in_raw))
    vault_out = D(int(vault_out_raw))
    s = to_dec(s_raw)
    f = to_dec(fee_rate)
    p0_in_1 = s * s
    mid = p0_in_1 if zero_for_one else ONE / p0_in_1
    fee_bps = f * BPS_SCALE
    if amt == ZERO:
        return {
            "amount_out_raw": ZERO,
            "sqrt_price_next_raw": s,
            "vault_exhausted": False,
            "total_cost_bps": ZERO,
            "fee_bps": ZERO,
            "impact_bps": ZERO,
        }
    if l == ZERO:
        return {
            "amount_out_raw": ZERO,
            "sqrt_price_next_raw": s,
            "vault_exhausted": True,
            "total_cost_bps": BPS_SCALE,
            "fee_bps": fee_bps,
            "impact_bps": BPS_SCALE - fee_bps,
        }
    amt_eff = amt * (ONE - f)
    if zero_for_one:
        denom = l + amt_eff * s
        s_next = (l * s) / denom
        curve_out = (l * s * s * amt_eff) / denom
    else:
        s_next = s + amt_eff / l
        curve_out = (l * amt_eff) / (s * (l * s + amt_eff))
    exhausted = curve_out > vault_out
    out_raw = vault_out if exhausted else curve_out
    s_next_out = s_next
    if exhausted:
        if zero_for_one:
            s_clamped = s - vault_out / l
            s_next_out = s_clamped if s_clamped > ZERO else ZERO
        else:
            clamp_denom = l - vault_out * s
            s_next_out = (l * s) / clamp_denom if clamp_denom > ZERO else s_next
    exec_p = out_raw / amt
    total_bps = (ONE - exec_p / mid) * BPS_SCALE
    return {
        "amount_out_raw": out_raw,
        "sqrt_price_next_raw": s_next_out,
        "vault_exhausted": exhausted,
        "total_cost_bps": total_bps,
        "fee_bps": fee_bps,
        "impact_bps": total_bps - fee_bps,
    }


def clmm_buy_cost_bps(a: Any, f: Any, q: Any) -> Decimal:
    da, df, dq = to_dec(a), to_dec(f), to_dec(q)
    one_m_f = ONE - df
    q_eff = dq * one_m_f
    return (df + one_m_f * q_eff / (da + q_eff)) * BPS_SCALE


def clmm_venue_crossover_quote(
    a1: Any, f1: Any, a2: Any, f2: Any
) -> Optional[Tuple[Decimal, Decimal]]:
    da1, df1, da2, df2 = to_dec(a1), to_dec(f1), to_dec(a2), to_dec(f2)
    df = df1 - df2
    da = da1 - da2
    if df == ZERO or da == ZERO or (df * da) <= ZERO:
        return None
    q_cross = (da1 * da2 * df) / ((ONE - df1) * (ONE - df2) * da)
    cost_bps = clmm_buy_cost_bps(da1, df1, q_cross)
    return q_cross, cost_bps


def cpmm_swap_exact_in(
    x: Any, y: Any, dx: Any, fee_rate: Any
) -> Tuple[Decimal, Decimal, Decimal, Decimal]:
    rx, ry, in_amt, f = to_dec(x), to_dec(y), to_dec(dx), to_dec(fee_rate)
    if in_amt == ZERO:
        return ZERO, ZERO, ZERO, ZERO
    dx_eff = in_amt * (ONE - f)
    dy = (ry * dx_eff) / (rx + dx_eff)
    p_mid = ry / rx
    p_exec = dy / in_amt
    total_bps = (ONE - p_exec / p_mid) * BPS_SCALE
    fee_bps = f * BPS_SCALE
    impact_bps = (ONE - f) * dx_eff / (rx + dx_eff) * BPS_SCALE
    return dy, total_bps, fee_bps, impact_bps


MIN_CLMM_TICK = -443_636
MAX_CLMM_TICK = 443_636
TICK_BASE = D("1.0001")
LN_TICK_BASE = TICK_BASE.ln()


def tick_to_price(tick: int, d0: int = 0, d1: int = 0) -> Decimal:
    if tick < MIN_CLMM_TICK or tick > MAX_CLMM_TICK:
        raise ValueError(f"tick out of bounds [{MIN_CLMM_TICK}, {MAX_CLMM_TICK}]: {tick}")
    if d0 < 0 or d1 < 0:
        raise ValueError("decimals must be non-negative")
    return (TICK_BASE ** tick) * (TEN ** (d0 - d1))


def price_to_tick(price: Any, d0: int = 0, d1: int = 0) -> int:
    p = to_dec(price)
    if p <= ZERO:
        raise ValueError("price must be strictly positive")
    if d0 < 0 or d1 < 0:
        raise ValueError("decimals must be non-negative")
    raw_price = p * (TEN ** (d1 - d0))
    raw_tick = int((raw_price.ln() / LN_TICK_BASE).to_integral_value(rounding=ROUND_FLOOR))
    tick = max(MIN_CLMM_TICK, min(MAX_CLMM_TICK, raw_tick))
    while tick < MAX_CLMM_TICK and tick_to_price(tick + 1, d0, d1) <= p:
        tick += 1
    while tick > MIN_CLMM_TICK and tick_to_price(tick, d0, d1) > p:
        tick -= 1
    return tick


# ---------------------------------------------------------------------------
# 3-DEX On-Chain Fee Formulas
# ---------------------------------------------------------------------------

def raydium_clmm_net_lp_fee_bps(trade_ppm: int, proto_ppm: int, fund_ppm: int) -> Decimal:
    return (D(trade_ppm) * D(1_000_000 - proto_ppm - fund_ppm)) / D(100_000_000)


def orca_whirlpool_net_lp_fee_bps(fee_ppm: int, proto_bps_of_fee: int) -> Decimal:
    return (D(fee_ppm) * D(10_000 - proto_bps_of_fee)) / PPM_SCALE


def meteora_dlmm_fee_bps(
    base_factor: int,
    bin_step: int,
    power_factor: int,
    variable_fee_control: int,
    volatility_accumulator: int,
    filter_period: int,
    decay_period: int,
    reduction_factor: int,
    elapsed_seconds: int,
    protocol_share: int,
) -> Dict[str, Any]:
    dt = max(0, int(elapsed_seconds))
    base_fee = int(base_factor) * int(bin_step) * 10 * (10 ** int(power_factor))
    if dt >= int(decay_period):
        va_eff = 0
        state = "DECAYED_ZERO"
    elif dt >= int(filter_period):
        va_eff = (int(volatility_accumulator) * int(reduction_factor)) // 10_000
        state = "STEP_DECAYED"
    else:
        va_eff = int(volatility_accumulator)
        state = "ACTIVE"
    v_prod = va_eff * int(bin_step)
    var_num = v_prod * v_prod * int(variable_fee_control)
    var_fee = (var_num + METEORA_VAR_DIVISOR - 1) // METEORA_VAR_DIVISOR if var_num > 0 else 0
    gross = min(METEORA_MAX_FEE_RATE, base_fee + var_fee)
    base_bps = D(base_fee) / METEORA_BPS_SCALE
    var_bps = D(var_fee) / METEORA_BPS_SCALE
    gross_bps = D(gross) / METEORA_BPS_SCALE
    lp_share = D(10_000 - int(protocol_share)) / BPS_SCALE
    net_bps = gross_bps * lp_share
    return {
        "base_fee_bps": base_bps,
        "variable_fee_bps": var_bps,
        "gross_fee_bps": gross_bps,
        "net_lp_fee_bps": net_bps,
        "va_eff": va_eff,
        "decay_state": state,
    }


# ---------------------------------------------------------------------------
# LVR, MMR 400ms Poisson, Break-Even Sigma & Guarded Volatility
# ---------------------------------------------------------------------------

def continuous_lvr_daily(
    liq_human: Any,
    s_spot: Any,
    sigma_annual: Any,
    sa: Any,
    sb: Any,
    days_per_year: int = 365,
) -> Decimal:
    l, s, sig, a, b = to_dec(liq_human), to_dec(s_spot), to_dec(sigma_annual), to_dec(sa), to_dec(sb)
    if s <= a or s >= b:
        return ZERO
    return (l * s * sig * sig) / (FOUR * D(days_per_year))


def mmr_poisson_trade_prob(
    fee_rate: Any,
    sigma_annual: Any,
    slot_seconds: Any = "0.4",
    year_seconds: Any = "31536000",
    exact_log_spread: bool = False,
) -> Decimal:
    f = to_dec(fee_rate)
    sig = to_dec(sigma_annual)
    slot_s = to_dec(slot_seconds)
    yr_s = to_dec(year_seconds)
    if f == ZERO:
        return ONE
    if sig == ZERO:
        return ZERO
    gamma = -(ONE - f).ln() if exact_log_spread else f
    sig_b = sig * (slot_s / yr_s).sqrt()
    return ONE / (ONE + gamma * TWO.sqrt() / sig_b)


def break_even_sigma(
    pool_daily_net_fee_usd: Any,
    pool_liquidity_human: Any,
    user_liquidity_human: Any,
    s_spot: Any,
    days_per_year: int = 365,
) -> Decimal:
    fee = to_dec(pool_daily_net_fee_usd)
    lp = to_dec(pool_liquidity_human)
    lu = to_dec(user_liquidity_human)
    s = to_dec(s_spot)
    total_l = lp + lu
    if total_l == ZERO or fee == ZERO:
        return ZERO
    return ((FOUR * D(days_per_year) * fee) / (total_l * s)).sqrt()


def replay_clmm_ohlcv(
    candles: Sequence[Sequence[Any]],
    deposit_usd: Any,
    price_lower: Any,
    price_upper: Any,
    pool_liquidity_human: Any,
    net_lp_fee_rate: Any,
    sigma_annual: Any,
    gross_trade_fee_rate: Any = None,
    bar_seconds: Optional[int] = None,
    in_range_mode: str = "overlap",
    days_per_year: int = 365,
    entry_price: Any = None,
) -> Dict[str, Any]:
    deposit = to_dec(deposit_usd)
    pa = to_dec(price_lower)
    pb = to_dec(price_upper)
    l_pool = to_dec(pool_liquidity_human)
    net_fee = to_dec(net_lp_fee_rate)
    gross_fee = net_fee if gross_trade_fee_rate is None else to_dec(gross_trade_fee_rate)
    sigma = to_dec(sigma_annual)
    days_yr = D(days_per_year)

    bars = []
    for row in candles:
        ts = float(row[0])
        o, h, l, c, v = to_dec(row[1]), to_dec(row[2]), to_dec(row[3]), to_dec(row[4]), to_dec(row[5])
        if o > ZERO and h > ZERO and l > ZERO and c > ZERO and v >= ZERO:
            bars.append((ts, o, h, l, c, v))
    bars.sort(key=lambda x: x[0])

    mmr_p = mmr_poisson_trade_prob(gross_fee, sigma)
    if not bars:
        return {
            "bar_count": 0,
            "cum_fee_usd": ZERO,
            "cum_lvr_usd": ZERO,
            "cum_mmr_arb_usd": ZERO,
            "time_in_range_frac": ZERO,
            "bar_lvrs": [],
        }

    bar_sec = 3600 if bar_seconds is None else bar_seconds
    if bar_seconds is None and len(bars) >= 2:
        diffs = sorted(bars[i][0] - bars[i - 1][0] for i in range(1, len(bars)) if bars[i][0] > bars[i - 1][0])
        if diffs:
            bar_sec = int(diffs[len(diffs) // 2])
    bar_days = D(bar_sec) / D(86_400)

    entry_p = bars[0][1] if entry_price is None else to_dec(entry_price)
    s0 = entry_p.sqrt()
    sa = pa.sqrt()
    sb = pb.sqrt()
    l_user = clmm_liquidity_from_usd(deposit, s0, sa, sb)
    denom_l = l_pool + l_user
    share = (l_user / denom_l) if denom_l > ZERO else ZERO

    cum_fee = ZERO
    cum_lvr = ZERO
    cum_mmr = ZERO
    sum_in_range = ZERO
    bar_lvrs: List[Decimal] = []
    for _, _o, h, l, c, v in bars:
        low = l if l <= h else h
        high = h if h >= l else l
        overlap_lo = c
        overlap_hi = c
        if in_range_mode == "close" or high == low:
            in_range_frac = ONE if (c > pa and c < pb) else ZERO
        else:
            overlap_lo = low if low > pa else pa
            overlap_hi = high if high < pb else pb
            if overlap_hi <= overlap_lo:
                in_range_frac = ZERO
            else:
                in_range_frac = (overlap_hi - overlap_lo) / (high - low)

        bar_fee = v * net_fee * share * in_range_frac
        s_close = c.sqrt()
        if in_range_mode == "close":
            bar_lvr = continuous_lvr_daily(l_user, s_close, sigma, sa, sb, days_per_year) * bar_days
        elif in_range_frac > ZERO:
            s_mid = (
                (overlap_lo.sqrt() + overlap_hi.sqrt()) / TWO
                if (s_close <= sa or s_close >= sb)
                else s_close
            )
            bar_lvr = l_user * s_mid * sigma * sigma / (FOUR * days_yr) * bar_days * in_range_frac
        else:
            bar_lvr = ZERO
        bar_mmr = bar_lvr * mmr_p
        cum_fee += bar_fee
        cum_lvr += bar_lvr
        cum_mmr += bar_mmr
        sum_in_range += in_range_frac
        bar_lvrs.append(bar_lvr)

    return {
        "bar_count": len(bars),
        "user_liquidity_human": l_user,
        "cum_fee_usd": cum_fee,
        "cum_lvr_usd": cum_lvr,
        "cum_mmr_arb_usd": cum_mmr,
        "time_in_range_frac": sum_in_range / D(len(bars)),
        "bar_lvrs": bar_lvrs,
    }


def realized_vol_estimators(
    candles: Sequence[Sequence[Any]],
    periods_per_year: int = 8760,
) -> Dict[str, Optional[Decimal] | int]:
    ann = D(periods_per_year)
    valid = []
    rejected = 0
    for row in candles:
        try:
            ts = float(row[0])
            o, h, l, c = to_dec(row[1]), to_dec(row[2]), to_dec(row[3]), to_dec(row[4])
            if o <= ZERO or h <= ZERO or l <= ZERO or c <= ZERO or h < l:
                rejected += 1
                continue
            valid.append((ts, o, h, l, c))
        except Exception:
            rejected += 1
    valid.sort(key=lambda x: x[0])
    n = len(valid)
    if n < 2:
        return {
            "close_to_close": None,
            "parkinson": None,
            "rogers_satchell": None,
            "valid_bars": n,
            "rejected_bars": rejected,
        }
    cc = None
    if n >= 3:
        rets = [(valid[i][4] / valid[i - 1][4]).ln() for i in range(1, n)]
        m = D(len(rets))
        mean = sum(rets, ZERO) / m
        sq = sum(((r - mean) * (r - mean) for r in rets), ZERO)
        cc = (sq / (m - ONE) * ann).sqrt()
    ln2 = TWO.ln()
    pk_sum = ZERO
    rs_sum = ZERO
    for _, o, h, l, c in valid:
        hl = (h / l).ln()
        pk_sum += hl * hl
        rs_sum += (h / c).ln() * (h / o).ln() + (l / c).ln() * (l / o).ln()
    pk = (pk_sum / (FOUR * D(n) * ln2) * ann).sqrt()
    rs_var = max(ZERO, rs_sum / D(n))
    rs = (rs_var * ann).sqrt()
    return {
        "close_to_close": cc,
        "parkinson": pk,
        "rogers_satchell": rs,
        "valid_bars": n,
        "rejected_bars": rejected,
    }


# ---------------------------------------------------------------------------
# Token-2022 ScaledUiAmount & RWA Gap-VaR
# ---------------------------------------------------------------------------

def active_scaled_ui_multiplier(
    multiplier: Any, new_multiplier: Any, effective_ts: int, now_ts: int
) -> Decimal:
    m_old = to_dec(multiplier)
    m_new = to_dec(new_multiplier)
    if now_ts >= effective_ts and m_new > ZERO:
        return m_new
    return m_old


def scaled_ui_price(raw_price: Any, m0: Any, m1: Any = ONE) -> Decimal:
    return to_dec(raw_price) * to_dec(m1) / to_dec(m0)


def scaled_phantom_premium_bps(m0: Any, m1: Any = ONE) -> Decimal:
    return (to_dec(m0) / to_dec(m1) - ONE) * BPS_SCALE


def token2022_ui_amount_floor(raw_u64: int | str, decimals: int, active_mult: Any) -> Decimal:
    scale = TEN ** int(decimals)
    scaled_atomic = (D(int(raw_u64)) * to_dec(active_mult)).to_integral_value(rounding=ROUND_FLOOR)
    return scaled_atomic / scale


def nyse_weekend_gap_parametric(
    daily_candles: Sequence[Sequence[Any]],
    closure_hours: Any = NYSE_WEEKEND_CLOSURE_HOURS,
) -> Dict[str, Optional[Decimal] | int]:
    scale = (to_dec(closure_hours) / D(24)).sqrt()
    valid = sorted(
        [(float(c[0]), to_dec(c[4])) for c in daily_candles if to_dec(c[1]) > ZERO and to_dec(c[4]) > ZERO],
        key=lambda x: x[0],
    )
    rets = [(valid[i][1] / valid[i - 1][1]).ln() for i in range(1, len(valid))]
    if len(rets) < 2:
        return {"sigma_daily": None, "var95": None, "cvar95": None, "var99": None, "cvar99": None, "n_daily": len(rets)}
    mean = sum(rets, ZERO) / D(len(rets))
    sq = sum(((r - mean) * (r - mean) for r in rets), ZERO)
    sig_d = (sq / D(len(rets) - 1)).sqrt()
    sig_w = sig_d * scale
    return {
        "sigma_daily": sig_d,
        "sigma_weekend": sig_w,
        "var95": sig_w * Z_95 * HUNDRED,
        "cvar95": sig_w * ES_MULT_95 * HUNDRED,
        "var99": sig_w * Z_99 * HUNDRED,
        "cvar99": sig_w * ES_MULT_99 * HUNDRED,
        "n_daily": len(rets),
    }


# ---------------------------------------------------------------------------
# Perp Funding Carry, Whalley-Wilmott Band & AR(1) Half-Life
# ---------------------------------------------------------------------------

def funding_simple_apr_and_compounded_apy(
    funding_rate_pct: Any, interval_hours: int | float, days_per_year: int = 365
) -> Tuple[Decimal, Decimal, Decimal]:
    f_dec = to_dec(funding_rate_pct) / HUNDRED
    periods = (D(days_per_year) * D(24)) / to_dec(interval_hours)
    simple_apr_pct = f_dec * periods * HUNDRED
    one_plus = ONE + f_dec
    if one_plus <= ZERO:
        comp_apy_pct = D("-100")
    else:
        # Use exact exp(periods * ln(1+f)) for arbitrary periods, or integer power when integer
        if periods == int(periods):
            comp_apy_pct = (one_plus ** int(periods) - ONE) * HUNDRED
        else:
            comp_apy_pct = ((periods * one_plus.ln()).exp() - ONE) * HUNDRED
    return f_dec, simple_apr_pct, comp_apy_pct


def whalley_wilmott_band(
    cost_rate: Any, gamma: Any, risk_aversion: Any, spot_price: Any
) -> Decimal:
    k, g, lam, s = to_dec(cost_rate), abs(to_dec(gamma)), to_dec(risk_aversion), to_dec(spot_price)
    if k == ZERO or g == ZERO:
        return ZERO
    inner = D("1.5") * k * s * g * g / lam
    return (inner.ln() / D(3)).exp()


def ar1_half_life(series: Sequence[Any], min_samples: int = 30) -> Tuple[Optional[Decimal], Optional[Decimal], Optional[str]]:
    n = len(series)
    if n < min_samples:
        return None, None, "INSUFFICIENT_SAMPLES"
    xs = [to_dec(v) for v in series]
    pairs = n - 1
    mx = sum(xs[:pairs], ZERO) / D(pairs)
    my = sum(xs[1:], ZERO) / D(pairs)
    cov = sum(((xs[i] - mx) * (xs[i + 1] - my) for i in range(pairs)), ZERO)
    vx = sum(((xs[i] - mx) * (xs[i] - mx) for i in range(pairs)), ZERO)
    if vx == ZERO:
        return None, None, "ZERO_VARIANCE"
    phi = cov / vx
    if phi <= ZERO:
        return phi, None, "NON_POSITIVE_PHI"
    if phi >= ONE:
        return phi, None, "NON_STATIONARY_UNIT_ROOT"
    hl = -(TWO.ln()) / phi.ln()
    return phi, hl, None


# ---------------------------------------------------------------------------
# Path Risk Metrics & Canonical SHA-256 Receipts
# ---------------------------------------------------------------------------

def equity_max_dd_and_downside_var(
    returns: Sequence[Any], rf: Any = "0"
) -> Tuple[Decimal, Decimal, Decimal]:
    rf_d = to_dec(rf)
    rs = [to_dec(r) for r in returns]
    if not rs:
        return ONE, ZERO, ZERO
    eq = ONE
    peak = ONE
    max_dd = ZERO
    ds_sq = ZERO
    for r in rs:
        eq = max(ZERO, eq * (ONE + r))
        if eq > peak:
            peak = eq
        if peak > ZERO:
            dd = (peak - eq) / peak
            if dd > max_dd:
                max_dd = dd
        diff = r - rf_d
        if diff < ZERO:
            ds_sq += diff * diff
    return eq, max_dd, ds_sq / D(len(rs))


def psr_variance(sr: Any, g3: Any, g4: Any, t_obs: int) -> Optional[Decimal]:
    if not isinstance(t_obs, int) or t_obs <= 2:
        return None
    denom = t_obs - 1
    if denom <= 0:
        return None
    sr_d, g3_d, g4_d = to_dec(sr), to_dec(g3), to_dec(g4)
    num = ONE - g3_d * sr_d + ((g4_d - ONE) / FOUR) * sr_d * sr_d
    if num <= ZERO:
        return None
    return num / D(denom)


def _jcs_format_float(x: float) -> str:
    """Format an IEEE-754 float strictly per RFC 8785 / ECMAScript Number::toString."""
    import math
    if not math.isfinite(x):
        raise ValueError(f"Cannot canonicalize non-finite float: {x}")
    if x == 0.0:
        return "0"
    neg = x < 0.0
    ax = -x if neg else x
    # Python repr(float) produces the shortest round-trip IEEE-754 decimal (same digits as ECMAScript)
    s = repr(ax)
    if "e" in s or "E" in s:
        mant, exp_s = s.lower().split("e")
        exp = int(exp_s)
    else:
        mant, exp = s, 0
    if "." in mant:
        int_p, frac_p = mant.split(".")
        digits = (int_p + frac_p).lstrip("0")
        exp_adj = exp + len(int_p) - 1 if int_p != "0" else exp - (len(frac_p) - len(frac_p.lstrip("0"))) - 1
    else:
        digits = mant.lstrip("0")
        exp_adj = exp + len(digits) - 1
    digits = digits.rstrip("0") or "0"
    k = len(digits)
    n = exp_adj + 1  # value = 0.<digits> * 10^n
    if k <= n <= 21:
        out = digits + ("0" * (n - k))
    elif 0 < n <= 21:
        out = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        out = "0." + ("0" * (-n)) + digits
    elif k == 1:
        sign = "+" if n - 1 >= 0 else "-"
        out = f"{digits}e{sign}{abs(n - 1)}"
    else:
        sign = "+" if n - 1 >= 0 else "-"
        out = f"{digits[0]}.{digits[1:]}e{sign}{abs(n - 1)}"
    return ("-" + out) if neg else out


def canonicalize_json(value: Any) -> str:
    """RFC 8785 (JCS) deterministic canonical JSON matching TypeScript canonicalizeJson."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return _jcs_format_float(value)
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("Cannot canonicalize non-finite Decimal")
        return json.dumps(str(value), ensure_ascii=False)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonicalize_json(item) for item in value) + "]"
    if isinstance(value, dict):
        # RFC 8785 orders keys by UTF-16 code units
        keys = sorted(value.keys(), key=lambda s: s.encode("utf-16-be"))
        return "{" + ",".join(
            f"{json.dumps(k, ensure_ascii=False)}:{canonicalize_json(value[k])}"
            for k in keys
        ) + "}"
    raise TypeError(f"Unsupported type in canonicalize_json: {type(value)}")


def canonical_receipt_sha256(payload: Any) -> str:
    encoded = canonicalize_json(payload).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def build_spl_memo_payload(sha256_hex: str, pool_addr: str) -> Tuple[str, int]:
    memo = f"TICKPROOF:v1:{sha256_hex.strip().lower()}:{pool_addr.strip()[:8]}"
    return memo, len(memo.encode("utf-8"))
