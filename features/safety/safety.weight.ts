import type { SignalValue } from '@/features/health';
import type { DataSignCondition } from './safety.types';

const DAY = 86_400_000;
export const minimumWeighIns = 6;
export const weightChangeThresholdPct = 3;

const shiftDay = (day: string, amount: number) => new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY).toISOString().slice(0, 10);

/** SAFE-5: weigh-ins count on days t−13…t; the comparison is Trend Weight on day t against day t−14. */
export const weightChangeWindow = (today: string) => ({ startDay: shiftDay(today, -13), endDay: today, earlierDay: shiftDay(today, -14) });

/** Where unreadable weigh-ins fall: behind either Trend Weight, and on how many more days of the window. */
export interface UnreadableWeighIns { current: boolean; earlier: boolean; weighInDays: number }

/** `days` and `undated` as health reports them. One without a trusted date may be anywhere. */
export function placeUnreadable({ days, undated }: { days: ReadonlySet<string>; undated: number }, today: string, knownDays: ReadonlySet<string>): UnreadableWeighIns {
  const { startDay, earlierDay } = weightChangeWindow(today);
  const within = (from: string, to: string) => [...days].filter((day) => day >= from && day <= to);
  return {
    current: undated > 0 || within(shiftDay(today, -6), today).length > 0,
    earlier: undated > 0 || within(shiftDay(earlierDay, -6), earlierDay).length > 0,
    weighInDays: undated + within(startDay, today).filter((day) => !knownDays.has(day)).length,
  };
}

/**
 * An unknown endpoint is unknown, never zero change and never a raise. Readable weigh-ins that show the change raise
 * it, without figures when an unreadable one belongs in either average. Otherwise the result is unsure only when the
 * unreadable ones could have raised it.
 */
export function weightChange({ current, earlier, weighInDays, unreadable = { current: false, earlier: false, weighInDays: 0 } }: {
  current: SignalValue<number>;
  earlier: SignalValue<number>;
  weighInDays: number;
  unreadable?: UnreadableWeighIns;
}): DataSignCondition {
  const averagesUnsure = unreadable.current || unreadable.earlier;
  let changed = false;
  if (current.known && earlier.known) {
    const deltaKg = current.value - earlier.value;
    const deltaPct = deltaKg / earlier.value * 100;
    // The tolerance only absorbs binary rounding, so exactly 3.0% raises.
    changed = Math.abs(deltaPct) >= weightChangeThresholdPct - 1e-9;
    if (changed && weighInDays >= minimumWeighIns) return { raised: true, parameters: averagesUnsure ? null : { deltaKg, deltaPct } };
  }
  const possible = (current.known || unreadable.current) && (earlier.known || unreadable.earlier)
    && weighInDays + unreadable.weighInDays >= minimumWeighIns && (changed || averagesUnsure);
  return { raised: possible ? null : false };
}
