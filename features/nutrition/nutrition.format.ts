import type { GoalSelection } from './nutrition.types';

export const formatKcal = (value: number) => `${Math.round(value).toLocaleString()} kcal`;
export const formatGrams = (value: number) => `${Math.round(value).toLocaleString()} g`;

/** "+0.25" or "−1.23"; a value that rounds to zero has no sign. */
export function formatSigned(value: number, digits: number): string {
  const text = Math.abs(value).toFixed(digits);
  return `${Number(text) === 0 ? '' : value > 0 ? '+' : '−'}${text}`;
}
export const formatRate = (rate: Exclude<GoalSelection['ratePreset'], null>) => `${rate > 0 ? '+' : '−'}${Math.abs(rate)}% per week`;

/** "5 December" from a day key, in the device's locale. */
export const formatDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const slowerPresetText = (preset: GoalSelection['ratePreset']) =>
  `Your chosen rate isn’t reachable at your floor. ${preset === null ? 'No slower preset is available for this Goal.' : `Try a slower preset, ${formatRate(preset)}, in Settings.`}`;
