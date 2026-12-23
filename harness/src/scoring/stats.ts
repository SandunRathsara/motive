/**
 * In every statistic here `null` means "not known": a failed call, or a total with an unknown item. It ranks as worse
 * than any number, so an unknown can never improve a provider's result (unknown is never 0).
 */
export type Measure = number | null;

const rank = (values: readonly Measure[]): number[] => values.map((value) => value ?? Infinity).sort((a, b) => a - b);
const known = (value: number): Measure => Number.isFinite(value) ? value : null;

/** Nearest-rank percentile, `p` in 0–100. */
export function percentile(values: readonly Measure[], p: number): Measure {
  if (!values.length) return null;
  return known(rank(values)[Math.max(0, Math.ceil(p * values.length / 100) - 1)]);
}

export function median(values: readonly Measure[]): Measure {
  if (!values.length) return null;
  const sorted = rank(values);
  const middle = Math.floor(sorted.length / 2);
  return known(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

export const mean = (values: readonly number[]): Measure => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
export const sharePct = (part: number, whole: number): Measure => whole ? part / whole * 100 : null;
export const knownOnly = (values: readonly Measure[]): number[] => values.filter((value) => value !== null);
export const absolute = (value: Measure): Measure => value === null ? null : Math.abs(value);

/** Signed percent error. Against a reference of 0 only an exact 0 is measurable. */
export function errorPct(actual: Measure, reference: number): Measure {
  if (actual === null) return null;
  if (reference === 0) return actual === 0 ? 0 : null;
  return (actual - reference) / reference * 100;
}

/** Sample standard deviation over the mean. Unknown as soon as one run is. */
export function coefficientOfVariationPct(values: readonly Measure[]): Measure {
  const numbers = knownOnly(values);
  const average = mean(numbers);
  if (numbers.length < 2 || numbers.length !== values.length || average === null) return null;
  if (average === 0) return numbers.every((value) => value === 0) ? 0 : null;
  const variance = numbers.reduce((sum, value) => sum + (value - average) ** 2, 0) / (numbers.length - 1);
  return Math.sqrt(variance) / average * 100;
}
