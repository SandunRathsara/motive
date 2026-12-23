import type { DayIntake } from '@/lib/contracts/day-intake';
import type { HealthContextValue } from '@/features/health';
import type { ExplainedPlanChange } from '@/features/plan';
import { assembleRequest, type CoachSnapshot } from '../coach.context';
import { shiftDay } from '../coach.days';

/** Synthetic record as the other features' public contracts return it. */
export const asOf = '2026-12-10';
const value = (amount: number | null): HealthContextValue => {
  const coverage = { known: amount === null ? 0 : 5, of: 7, unit: 'days' } as const;
  return amount === null ? { known: false, reason: 'noSamples', coverage } : { known: true, value: amount, coverage };
};
const known = (amount: number, unknownCount = 0) => ({ known: amount, unknownCount });

export const planChange: ExplainedPlanChange = {
  change: {
    number: 3, kind: 'frequency', state: 'proposed', direction: 'down', before: 4, after: 3, snapshot: {}, createdAt: 0, resolvedAt: null, appliedAt: null, supersededBy: null,
  },
  explanation: {
    title: 'Weekly target 4 → 3 sessions', beforeText: '4 sessions a week', afterText: '3 sessions a week', why: 'You finished 2 of 4 sessions for 3 weeks.',
    evidence: [{ label: 'Completed sessions', value: '2, 2 and 2 of 4' }, { label: 'Sleep, 7-day mean', value: '6 h 40 min', context: true }],
    effect: 'A target you can meet.', horizon: 'From next Monday.', howToReverse: 'Revert within 7 days.',
  },
};

export function snapshot(changes: Partial<CoachSnapshot> = {}): CoachSnapshot {
  const intake: DayIntake = {
    day: asOf, entryCount: 2, pendingDraftCount: 0,
    totals: { kcal: known(1_640), proteinG: known(120), carbsG: known(0, 2), fatG: known(50, 1) },
  };
  return {
    asOf,
    health: {
      units: { weight: 'kg', sleep: 'min', hrv: 'ms', restingHeartRate: 'bpm' },
      days: [{
        day: asOf, weight: value(80.24), trendWeight: value(80.5), sleep: value(null),
        hrv: { value: value(52), baseline: value(55) }, restingHeartRate: { value: value(null), baseline: value(58) },
      }],
    },
    intakes: [intake],
    foodItems: [{
      itemId: 'item-secret', entryId: 'entry-secret', day: asOf, mealSlot: 'lunch', name: 'Rice', portionText: '1 bowl',
      nutrients: { kcal: 260.4, proteinG: 5, carbsG: 56, fatG: null },
    }],
    nutrition: { loggedDays: [{ day: asOf, logged: true }], expenditureKcal: null, insufficient: '11 of 14 Logged Days', adherence: null, lastReview: null },
    sessions: [{
      id: 'session-secret', day: shiftDay(asOf, -1), templateName: 'Full Body', deload: false,
      exercises: [{ name: 'Back Squat', sets: [{ type: 'working', loadKg: 80, reps: 8 }] }, { name: 'Pull-up', sets: [{ type: 'working', loadKg: null, reps: 6 }] }],
    }],
    completedSessionDays: [shiftDay(asOf, -1)], unreadableSessionDays: [], unreadableSetDays: [], sessionsThisWeek: 1,
    plan: { versionNumber: 2, state: { goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2_200, proteinFloorG: 128, weeklySessionTarget: 4 } },
    ageYears: 35, planChange: null, ...changes,
  };
}

export function assembled(changes: Partial<CoachSnapshot> = {}, question = 'How am I doing?') {
  const result = assembleRequest({ snapshot: snapshot(changes), question, turns: [] });
  if (!result.ok) throw new Error('fixture did not fit');
  return result;
}
