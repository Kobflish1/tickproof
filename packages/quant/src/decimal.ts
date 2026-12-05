import { Decimal } from "decimal.js";

/**
 * Exact 50-digit arbitrary-precision decimal arithmetic (BR-07).
 * Uses ROUND_HALF_EVEN (banker's rounding) to match Python Decimal default.
 */
export const DECIMAL_PRECISION = 50;

export const D = Decimal.clone({
  precision: DECIMAL_PRECISION,
  rounding: Decimal.ROUND_HALF_EVEN,
  toExpNeg: -30,
  toExpPos: 40,
});

export type Dec = Decimal;
export type NumericInput = Decimal | string | bigint | number;

export const ZERO: Dec = new D(0);
export const ONE: Dec = new D(1);
export const TWO: Dec = new D(2);
export const FOUR: Dec = new D(4);
export const EIGHT: Dec = new D(8);
export const TEN: Dec = new D(10);
export const HUNDRED: Dec = new D(100);
export const BPS_SCALE: Dec = new D(10_000);
export const PPM_SCALE: Dec = new D(1_000_000);
export const Q64: Dec = new D((1n << 64n).toString());

let _cachedSqrt10: Dec | null = null;
let _cachedSqrt2: Dec | null = null;

/** Exact sqrt(10) at 50 significant digits (BR-08 odd decimal sums). */
export function sqrt10(): Dec {
  if (_cachedSqrt10 === null) {
    _cachedSqrt10 = TEN.sqrt();
  }
  return _cachedSqrt10;
}

/** Exact sqrt(2) at 50 significant digits. */
export function sqrt2(): Dec {
  if (_cachedSqrt2 === null) {
    _cachedSqrt2 = TWO.sqrt();
  }
  return _cachedSqrt2;
}

/**
 * Strictly convert input to a precision-50 Decimal.
 * Rejects NaN, Infinity, empty strings, and unsafe IEEE-754 numbers exceeding
 * Number.MAX_SAFE_INTEGER (require string or bigint for u64/u128 values).
 */
export function toDec(value: NumericInput, label = "value"): Dec {
  if (typeof value === "bigint") {
    return new D(value.toString());
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new RangeError(`${label}: empty numeric string`);
    }
    const lower = trimmed.toLowerCase();
    if (lower === "nan" || lower === "infinity" || lower === "-infinity" || lower === "+infinity") {
      throw new RangeError(`${label}: non-finite numeric string "${value}"`);
    }
    let parsed: Dec;
    try {
      parsed = new D(trimmed);
    } catch {
      throw new RangeError(`${label}: invalid numeric string "${value}"`);
    }
    if (!parsed.isFinite()) {
      throw new RangeError(`${label}: non-finite decimal value`);
    }
    return parsed;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError(`${label}: non-finite JS number (${value})`);
    }
    if (Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      throw new RangeError(
        `${label}: unsafe JS number (${value}) exceeds MAX_SAFE_INTEGER; pass string or bigint`
      );
    }
    return new D(value);
  }
  if (Decimal.isDecimal(value)) {
    if (!value.isFinite()) {
      throw new RangeError(`${label}: non-finite Decimal`);
    }
    return new D(value.toString());
  }
  throw new TypeError(`${label}: unsupported numeric input type`);
}

/**
 * Strictly parse an exact integer from bigint or base-10 string (rejecting float/unsafe number).
 */
export function toBigIntStrict(value: bigint | string, label = "integer"): bigint {
  if (typeof value === "bigint") {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?[0-9]+$/.test(trimmed)) {
      throw new RangeError(`${label}: expected base-10 integer string, got "${value}"`);
    }
    return BigInt(trimmed);
  }
  throw new TypeError(`${label}: must be passed as bigint or base-10 string to avoid float64 truncation`);
}

/**
 * Strictly validate a non-negative safe JS integer (e.g. decimals, fee ppm, timestamps).
 */
export function assertNonNegativeSafeInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label}: expected non-negative safe integer, got ${value}`);
  }
  return value;
}

/** Floor to integer using Decimal.ROUND_FLOOR (matches Token-2022 ScaledUiAmount truncation). */
export function floorDec(value: NumericInput): Dec {
  return toDec(value).toDecimalPlaces(0, Decimal.ROUND_FLOOR);
}

/** Ceiling to integer using Decimal.ROUND_CEIL (matches Meteora DLMM variable fee rounding). */
export function ceilDec(value: NumericInput): Dec {
  return toDec(value).toDecimalPlaces(0, Decimal.ROUND_CEIL);
}

export function assertPositive(value: Dec, label: string): void {
  if (!value.isFinite() || value.lte(ZERO)) {
    throw new RangeError(`${label}: must be strictly positive, got ${value.toString()}`);
  }
}

export function assertNonNegative(value: Dec, label: string): void {
  if (!value.isFinite() || value.lt(ZERO)) {
    throw new RangeError(`${label}: must be non-negative, got ${value.toString()}`);
  }
}
