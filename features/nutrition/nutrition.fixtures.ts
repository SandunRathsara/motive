import type { KcalDecision, KcalNoChangeReason } from './nutrition.rules';
import type { GoalSelection } from './nutrition.types';

/**
 * Hand-worked reviews on day 21, shared by the tests and the verification loader (§10b). Every one starts from
 * the same Profile: male, 35, 180 cm, 80 kg, activity 1.5, so BMR and floor are 1,755 kcal at 80 kg and the
 * starting estimate is 2,632.5 kcal. Plan v1 is 21 days old. `daysAgo` runs from 21 (Plan v1) to 1 (yesterday).
 */
export const fixtureProfile = { sex: 'male', age: 35, heightCm: 180, activityLevel: 1.5, weightKg: 80 } as const;
export const fixtureStartingEstimateKcal = 2632.5;
export const fixtureDays = 21;

type ExpectedKcal =
  | (Partial<Extract<KcalDecision, { status: 'proposal' }>> & { status: 'proposal'; after: number; direction: 'up' | 'down' })
  | { status: 'noChange'; reason: KcalNoChangeReason };
export interface NutritionFixture {
  id: string;
  title: string;
  selection: GoalSelection;
  kcalTarget: number;
  proteinFloorG: number;
  proteinBasisWeightKg: number;
  /** Null is a day with nothing logged. */
  intakeKcal(daysAgo: number): number | null;
  /** Also asked for today (0). Null is a day without a weigh-in. */
  weightKg(daysAgo: number): number | null;
  /** Seeds a review one week ago that already recorded Under-Floor. */
  priorUnderFloorReview?: true;
  /** Seeds sessions in which every exercise stalls, so a Deload is due in the same open. */
  stalledTraining?: true;
  expected: { kcal: ExpectedKcal; proteinAfterG: number | null; underFloorRaised: boolean };
}

const fatLoss = { goal: 'fatLoss', ratePreset: -0.5 } as const;
const base = {
  selection: fatLoss, kcalTarget: 2250, proteinFloorG: 144, proteinBasisWeightKg: 80,
  intakeKcal: () => 2300, weightKg: () => 80,
};
/** (2,632.5 + 2,300) / 2 − 440 = 2,026.25, rounded to 2,050. */
const decrease = { status: 'proposal', after: 2050, direction: 'down', floorApplied: false, capApplied: false } as const;

export const nutritionFixtures: readonly NutritionFixture[] = [
  { ...base, id: 'nutrition-kcal-decrease', title: 'kcal decrease 2,250 → 2,050', expected: { kcal: decrease, proteinAfterG: null, underFloorRaised: false } },
  {
    // (2,632.5 + 2,000) / 2 − 440 = 1,876.25 → 1,900; the cap stops it at 2,000.
    ...base, id: 'nutrition-kcal-cap', title: 'kcal decrease limited to 250', intakeKcal: () => 2000,
    expected: { kcal: { status: 'proposal', after: 2000, direction: 'down', formulaKcal: 1900, capApplied: true, floorApplied: false }, proteinAfterG: null, underFloorRaised: false },
  },
  {
    // (2,632.5 + 2,100) / 2 − 660 = 1,706.25 → 1,700, below the floor.
    ...base, id: 'nutrition-kcal-floor', title: 'kcal stops at the floor', selection: { goal: 'fatLoss', ratePreset: -0.75 }, kcalTarget: 1950, intakeKcal: () => 2100,
    expected: { kcal: { status: 'proposal', after: 1755, direction: 'down', formulaKcal: 1700, floorApplied: true, rateUnreachable: true, suggestedSlowerPreset: -0.5 }, proteinAfterG: null, underFloorRaised: false },
  },
  {
    // Mean intake 2,066.7 asks for 1,900, but the last 7 Logged Days average 1,600.
    ...base, id: 'nutrition-under-floor', title: 'Under-Floor blocks a decrease', intakeKcal: (daysAgo) => daysAgo > 7 ? 2300 : 1600,
    expected: { kcal: { status: 'noChange', reason: 'underFloor' }, proteinAfterG: null, underFloorRaised: true },
  },
  {
    ...base, id: 'nutrition-insufficient', title: 'Insufficient: 11 Logged Days, 5 weigh-ins', intakeKcal: (daysAgo) => daysAgo <= 11 ? 2300 : null,
    weightKg: (daysAgo) => [20, 17, 11, 5, 2].includes(daysAgo) ? 80 : null,
    expected: { kcal: { status: 'noChange', reason: 'insufficientEvidence' }, proteinAfterG: null, underFloorRaised: false },
  },
  {
    // −0.98 kg/wk at 79.98 kg is −1.23%. (2,632.5 + 2,978) / 2 − 439.9 = 2,365.4 → 2,350.
    ...base, id: 'nutrition-loss-too-fast', title: 'Losing too fast raises kcal', intakeKcal: () => 1900, weightKg: (daysAgo) => 82.5 - 0.14 * (fixtureDays - daysAgo),
    expected: { kcal: { status: 'proposal', after: 2350, direction: 'up', guardrail: 'lossTooFast', capApplied: false }, proteinAfterG: null, underFloorRaised: false },
  },
  {
    // +0.56 kg/wk at 80 kg is +0.7%. (2,632.5 + 2,234) / 2 + 220 = 2,653.25 → 2,650.
    ...base, id: 'nutrition-gain-too-fast', title: 'Gaining too fast lowers kcal', selection: { goal: 'muscleGain', ratePreset: 0.25 }, kcalTarget: 2850, proteinFloorG: 128,
    intakeKcal: () => 2850, weightKg: (daysAgo) => 78.56 + 0.08 * (fixtureDays - daysAgo),
    expected: { kcal: { status: 'proposal', after: 2650, direction: 'down', guardrail: 'gainTooFast' }, proteinAfterG: null, underFloorRaised: false },
  },
  {
    ...base, id: 'nutrition-maintenance-band', title: 'Maintenance: weight is steady', selection: { goal: 'maintenance', ratePreset: null }, kcalTarget: 2650, proteinFloorG: 128,
    expected: { kcal: { status: 'noChange', reason: 'maintenanceBand' }, proteinAfterG: null, underFloorRaised: false },
  },
  {
    // 76 × 1.8 = 136.8. kcal: (2,632.5 + 2,700) / 2 − 418 = 2,248.25 → 2,250, unchanged.
    ...base, id: 'nutrition-protein', title: 'Protein floor 144 → 137 g', intakeKcal: () => 2700, weightKg: () => 76,
    expected: { kcal: { status: 'noChange', reason: 'deadband' }, proteinAfterG: 137, underFloorRaised: false },
  },
  {
    ...base, id: 'nutrition-sustained-under-floor', title: 'Under-Floor at two reviews in a row', intakeKcal: () => 1600, priorUnderFloorReview: true,
    expected: { kcal: { status: 'noChange', reason: 'underFloor' }, proteinAfterG: null, underFloorRaised: true },
  },
  { ...base, id: 'nutrition-kcal-before-deload', title: 'kcal takes the slot before a Deload', stalledTraining: true, expected: { kcal: decrease, proteinAfterG: null, underFloorRaised: false } },
  {
    // (2,632.5 + 2,700) / 2 − 440 = 2,226.25 → 2,250.
    ...base, id: 'nutrition-no-change', title: 'No change: under 100 kcal', intakeKcal: () => 2700,
    expected: { kcal: { status: 'noChange', reason: 'deadband' }, proteinAfterG: null, underFloorRaised: false },
  },
];
