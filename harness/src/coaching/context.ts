import type { CoachingContext } from '../contract';

/**
 * Builds wholly invented Coaching Contexts. Nothing here comes from a real person: values follow fixed formulas, so
 * every run of the bake-off sends the same bytes.
 */
type Day = CoachingContext['days'][number];
type PlanChange = NonNullable<CoachingContext['planChange']>;

export interface Persona {
  plan: Omit<CoachingContext['plan'], 'ref'>;
  /** First of the 28 days, then a steady change per day. */
  weightKg: number; weightPerDayKg: number;
  kcal: number; proteinG: number; carbsG: number; fatG: number;
  sleepMin: number; hrvMs: number; restingHrBpm: number;
  expenditureKcal: number; adherence: string;
  /** Used only beside this persona's kcal Plan Change. */
  lastReview: string;
  lifts: readonly { exercise: string; loadKg: number; reps: number }[];
}

export interface ContextOptions {
  planChange?: Omit<PlanChange, 'ref'>;
  /** Overrides applied to each day; `index` 27 is today. Return null values to state unknowns. */
  day?: (index: number) => Partial<Omit<Day, 'ref' | 'day'>>;
  /** Replaces the nutrition summary's shortfall and removes the estimate. */
  insufficient?: string;
  withoutFood?: boolean;
  /** Pair it with null `completedSessions` and `sessionsThisWeek` for the sessions it counts. */
  unreadable?: CoachingContext['unreadable'];
}

const dayCount = 28;
const asOf = '2026-03-29';
const dateOf = (index: number): string => new Date(Date.UTC(2026, 2, 29) - (dayCount - 1 - index) * 86_400_000).toISOString().slice(0, 10);
/** A repeating weekly wobble that sums to zero, so trends stay what the persona says. */
const wobble = [0.2, -0.3, 0.1, 0.4, -0.2, -0.1, -0.1];
const wave = (index: number, size: number): number => (wobble[index % wobble.length] ?? 0) * size;
const round = (value: number, digits = 0): number => Number(value.toFixed(digits));

/** Shares of the day's kcal, carbs and fat, and of its protein. Each column sums to 1, so items always add up to the day. */
const meals = [
  { mealSlot: 'breakfast', name: 'Oatmeal with milk and banana', portion: '1 bowl', share: 0.25, proteinShare: 0.2 },
  { mealSlot: 'lunch', name: 'Chicken and rice', portion: '1 plate', share: 0.35, proteinShare: 0.45 },
  { mealSlot: 'dinner', name: 'Lentil curry with flatbread', portion: '1 bowl and 1 piece', share: 0.4, proteinShare: 0.35 },
] as const;
const part = (value: number | null, share: number): number | null => value === null ? null : round(value * share);

export function syntheticContext(persona: Persona, options: ContextOptions = {}): CoachingContext {
  let refs = 0;
  const ref = (): string => `e${refs += 1}`;
  const trend = (index: number): number => round(persona.weightKg + persona.weightPerDayKg * index, 1);

  const days: Day[] = Array.from({ length: dayCount }, (_, index) => ({
    ref: ref(), day: dateOf(index),
    weightKg: round(trend(index) + wave(index, 1), 1), trendWeightKg: trend(index),
    sleepMin: round(persona.sleepMin + wave(index, 60)),
    hrvMs: round(persona.hrvMs + wave(index, 12)), hrvBaselineMs: persona.hrvMs,
    restingHrBpm: round(persona.restingHrBpm + wave(index, 5)), restingHrBaselineBpm: persona.restingHrBpm,
    kcal: round(persona.kcal + wave(index, 300)), proteinG: round(persona.proteinG + wave(index, 30)),
    carbsG: round(persona.carbsG + wave(index, 40)), fatG: round(persona.fatG + wave(index, 15)),
    unknownFoodItems: 0, loggedDay: true, completedSessions: index % 7 === 0 || index % 7 === 2 || index % 7 === 4 ? 1 : 0,
    ...options.day?.(index),
  }));
  const coverage = (known: (day: Day) => boolean) => ({ known: days.filter(known).length, of: dayCount });
  const recent = days.slice(-7);

  return {
    asOf,
    units: { weight: 'kg', sleep: 'min', hrv: 'ms', restingHeartRate: 'bpm', energy: 'kcal', macros: 'g' },
    days,
    coverage: {
      weight: coverage((day) => day.weightKg !== null), sleep: coverage((day) => day.sleepMin !== null), hrv: coverage((day) => day.hrvMs !== null),
      restingHeartRate: coverage((day) => day.restingHrBpm !== null), loggedDays: coverage((day) => day.loggedDay === true),
    },
    plan: { ref: ref(), ...persona.plan },
    nutrition: {
      ref: ref(), expenditureKcal: options.insufficient ? null : persona.expenditureKcal, insufficient: options.insufficient ?? null,
      adherence: options.insufficient ? null : persona.adherence, lastReview: options.insufficient ? null : options.planChange?.kind === 'kcal' ? persona.lastReview : `${asOf}: no change needed`,
    },
    food: options.withoutFood ? [] : recent.filter((day) => day.loggedDay === true).flatMap(({ day, kcal, proteinG, carbsG, fatG }) => meals.map(({ mealSlot, name, portion, share, proteinShare }) => ({
      ref: ref(), day, mealSlot, name, portion, kcal: part(kcal, share), proteinG: part(proteinG, proteinShare), carbsG: part(carbsG, share), fatG: part(fatG, share),
    }))),
    training: recent.filter((day) => (day.completedSessions ?? 0) > 0).flatMap(({ day }) => persona.lifts.map(({ exercise, loadKg, reps }) => ({
      ref: ref(), day, session: 'Full body', deload: false, exercise,
      sets: [{ type: 'warmup' as const, loadKg: round(loadKg / 2), reps: 8 }, ...[0, 1, 2].map((drop) => ({ type: 'working' as const, loadKg, reps: Math.max(1, reps - drop) }))],
    }))),
    planChange: options.planChange ? { ref: ref(), ...options.planChange } : null,
    unreadable: options.unreadable ?? { sessions: 0, sets: 0 },
  };
}

const lifts = [
  { exercise: 'Back squat', loadKg: 90, reps: 8 }, { exercise: 'Bench press', loadKg: 65, reps: 8 },
  { exercise: 'Barbell row', loadKg: 60, reps: 10 }, { exercise: 'Overhead press', loadKg: 40, reps: 9 },
] as const;

/** Losing about 0.25 kg a week against a goal of 0.5% a week. */
export const slowLoss: Persona = {
  plan: { goal: 'fatLoss', ratePresetPctPerWeek: -0.5, kcalTarget: 2_350, proteinFloorG: 148, weeklySessionTarget: 3, sessionsThisWeek: 3, ageYears: 34 },
  weightKg: 82.4, weightPerDayKg: -0.036, kcal: 2_340, proteinG: 151, carbsG: 255, fatG: 78, sleepMin: 432, hrvMs: 52, restingHrBpm: 58,
  expenditureKcal: 2_658, adherence: '21 of 21 Logged Days; mean intake 2,340 kcal against a 2,350 kcal target', lastReview: '2026-03-29: proposed Plan Change #4',
  lifts,
};

/** Losing about 1 kg a week, faster than the 1.0% guardrail. */
export const fastLoss: Persona = {
  plan: { goal: 'fatLoss', ratePresetPctPerWeek: -0.75, kcalTarget: 1_900, proteinFloorG: 146, weeklySessionTarget: 4, sessionsThisWeek: 3, ageYears: 41 },
  weightKg: 82.9, weightPerDayKg: -0.14, kcal: 1_880, proteinG: 149, carbsG: 178, fatG: 62, sleepMin: 401, hrvMs: 44, restingHrBpm: 61,
  expenditureKcal: 2_780, adherence: '21 of 21 Logged Days; mean intake 1,880 kcal against a 1,900 kcal target', lastReview: '2026-03-29: proposed Plan Change #7',
  lifts,
};

/** Barely gaining against a goal of 0.25% a week. */
export const slowGain: Persona = {
  plan: { goal: 'muscleGain', ratePresetPctPerWeek: 0.25, kcalTarget: 2_700, proteinFloorG: 112, weeklySessionTarget: 4, sessionsThisWeek: 3, ageYears: 27 },
  weightKg: 70.2, weightPerDayKg: 0.003, kcal: 2_690, proteinG: 126, carbsG: 372, fatG: 80, sleepMin: 455, hrvMs: 67, restingHrBpm: 54,
  expenditureKcal: 2_664, adherence: '21 of 21 Logged Days; mean intake 2,690 kcal against a 2,700 kcal target', lastReview: '2026-03-29: proposed Plan Change #3',
  lifts,
};

/** Holding steady. */
export const steady: Persona = {
  plan: { goal: 'maintenance', ratePresetPctPerWeek: 0, kcalTarget: 2_200, proteinFloorG: 104, weeklySessionTarget: 3, sessionsThisWeek: 3, ageYears: 52 },
  weightKg: 65.1, weightPerDayKg: 0, kcal: 2_190, proteinG: 109, carbsG: 264, fatG: 74, sleepMin: 418, hrvMs: 38, restingHrBpm: 63,
  expenditureKcal: 2_210, adherence: '21 of 21 Logged Days; mean intake 2,190 kcal against a 2,200 kcal target', lastReview: `${asOf}: no change needed`,
  lifts,
};
