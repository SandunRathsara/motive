import type { SignalValue } from '@/features/health';
import type { DataSignCondition } from './safety.types';

const DAY = 86_400_000;
export const minimumWeighIns = 6;
export const weightChangeThresholdPct = 3;

const shiftDay = (day: string, amount: number) => new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY).toISOString().slice(0, 10);

/** SAFE-5: weigh-ins count on days t−13…t; the comparison is Trend Weight on day t against day t−14. */
export const weightChangeWindow = (today: string) => ({ startDay: shiftDay(today, -13), endDay: today, earlierDay: shiftDay(today, -14) });

/** An unknown endpoint is unknown, never zero change and never a raise. */
export function weightChange({ current, earlier, weighInDays }: {
  current: SignalValue<number>;
  earlier: SignalValue<number>;
  weighInDays: number;
}): DataSignCondition {
  if (!current.known || !earlier.known || weighInDays < minimumWeighIns) return { raised: false };
  const deltaKg = current.value - earlier.value;
  const deltaPct = deltaKg / earlier.value * 100;
  // The tolerance only absorbs binary rounding, so exactly 3.0% raises.
  return Math.abs(deltaPct) >= weightChangeThresholdPct - 1e-9 ? { raised: true, parameters: { deltaKg, deltaPct } } : { raised: false };
}
