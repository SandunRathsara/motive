import type { NutrientTotals, PartialTotal } from '@/lib/contracts/ai-proxy';
import type { MealSlot } from '@/lib/contracts/day-intake';

export const mealSlotLabels: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
const units = { kcal: 'kcal', g: 'g' } as const;
type Unit = keyof typeof units;

// `|| 0` turns a rounded -0 into 0.
const whole = (value: number) => (Math.round(value) || 0).toLocaleString();
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** Rounds only here, at display. Unknown is "—", never 0 (FOOD-4). */
export const formatNutrient = (value: number | null, unit: Unit) => (value === null ? '—' : `${whole(value)} ${units[unit]}`);
/** "≥ 42 g" while an item is unknown; "—" when nothing at all is known. */
export function formatTotal(total: PartialTotal, unit: Unit): string {
  if (!total.unknownCount) return formatNutrient(total.known, unit);
  return total.known > 0 ? `≥ ${formatNutrient(total.known, unit)}` : '—';
}
export function unknownItemsText(totals: NutrientTotals): string | null {
  const count = Math.max(totals.kcal.unknownCount, totals.proteinG.unknownCount);
  return count ? `${plural(count, 'item')} unknown` : null;
}

const pad = (value: number) => String(value).padStart(2, '0');
/** 24-hour device-local time, "13:05". */
export function formatTime(epochMs: number): string {
  const date = new Date(epochMs);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
/** "Tue 8 Dec" in the device's own order and language. */
export const formatDate = (date: Date) => date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
/** Noon avoids every daylight-saving edge when a day key becomes a date. */
const noon = (day: string) => new Date(`${day}T12:00:00`);
export const formatDay = (day: string) => formatDate(noon(day));

export function shiftDay(day: string, days: number): string {
  const date = noon(day);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function dayTitle(day: string, today: string): string {
  if (day === today) return 'Today';
  return day === shiftDay(today, -1) ? 'Yesterday' : formatDay(day);
}

/** Replaces the clock time and keeps the calendar date. Null unless "HH:MM" (or "HH.MM") on a 24-hour clock. */
export function withClockTime(mealTime: number, text: string): number | null {
  const match = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(text.trim());
  if (!match) return null;
  const date = new Date(mealTime);
  date.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return date.getTime();
}
export function shiftCalendarDay(mealTime: number, days: number): number {
  const date = new Date(mealTime);
  date.setDate(date.getDate() + days);
  return date.getTime();
}
