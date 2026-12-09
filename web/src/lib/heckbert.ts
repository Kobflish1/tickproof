/**
 * Paul Heckbert (Graphics Gems, 1990) nice-number axis tick generator.
 * Produces clean human-readable increments from {1, 2, 5} * 10^k.
 */

export interface NiceScaleResult {
  min: number;
  max: number;
  step: number;
  ticks: number[];
  isNice: boolean;
}

export function niceNum(range: number, round: boolean): number {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const exponent = Math.floor(Math.log10(range));
  const fraction = range / Math.pow(10, exponent);
  let niceFraction: number;
  if (round) {
    if (fraction < 1.5) niceFraction = 1;
    else if (fraction < 3) niceFraction = 2;
    else if (fraction < 7) niceFraction = 5;
    else niceFraction = 10;
  } else {
    if (fraction <= 1) niceFraction = 1;
    else if (fraction <= 2) niceFraction = 2;
    else if (fraction <= 5) niceFraction = 5;
    else niceFraction = 10;
  }
  return niceFraction * Math.pow(10, exponent);
}

function roundToStepPrecision(value: number, step: number): number {
  if (Math.abs(value) < step * 1e-9) return 0;
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 2);
  const rounded = Number(value.toFixed(Math.min(10, decimals)));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function isNiceStep(step: number): boolean {
  if (!Number.isFinite(step) || step <= 0) return false;
  const exp = Math.floor(Math.log10(step));
  const frac = step / Math.pow(10, exp);
  const eps = 1e-6;
  return (
    Math.abs(frac - 1) < eps ||
    Math.abs(frac - 2) < eps ||
    Math.abs(frac - 2.5) < eps ||
    Math.abs(frac - 5) < eps ||
    Math.abs(frac - 10) < eps
  );
}

export function isNiceTickSet(ticks: readonly number[]): boolean {
  if (ticks.length < 2) return true;
  const firstStep = ticks[1]! - ticks[0]!;
  if (!isNiceStep(Math.abs(firstStep))) return false;
  for (let i = 2; i < ticks.length; i++) {
    const s = ticks[i]! - ticks[i - 1]!;
    if (Math.abs(s - firstStep) > Math.max(1e-6, Math.abs(firstStep) * 1e-4)) {
      return false;
    }
  }
  return true;
}

export function heckbertTicks(
  dataMin: number,
  dataMax: number,
  targetTickCount = 5,
  options?: { includeZero?: boolean; paddingFrac?: number }
): NiceScaleResult {
  const count = Math.max(2, Math.min(12, Math.round(targetTickCount)));
  let lo = Number.isFinite(dataMin) ? dataMin : 0;
  let hi = Number.isFinite(dataMax) ? dataMax : 1;

  if (options?.includeZero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }

  if (lo > hi) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }

  if (lo === hi) {
    const pad = lo === 0 ? 1 : Math.abs(lo) * 0.1;
    lo -= pad;
    hi += pad;
  } else if (options?.paddingFrac && options.paddingFrac > 0) {
    const span = hi - lo;
    lo -= span * options.paddingFrac;
    hi += span * options.paddingFrac;
    if (options.includeZero && dataMin >= 0 && lo < 0) lo = 0;
    if (options.includeZero && dataMax <= 0 && hi > 0) hi = 0;
  }

  const range = niceNum(hi - lo, false);
  const step = niceNum(range / (count - 1), true);
  const niceMin = roundToStepPrecision(Math.floor(lo / step) * step, step);
  const niceMax = roundToStepPrecision(Math.ceil(hi / step) * step, step);

  const ticks: number[] = [];
  const limit = niceMax + step * 0.5;
  for (let v = niceMin; v <= limit && ticks.length < 24; v += step) {
    ticks.push(roundToStepPrecision(v, step));
  }

  if (ticks.length < 2) {
    ticks.push(roundToStepPrecision(niceMin + step, step));
  }

  return {
    min: ticks[0]!,
    max: ticks[ticks.length - 1]!,
    step,
    ticks,
    isNice: isNiceTickSet(ticks),
  };
}
