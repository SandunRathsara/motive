import type { CoachingContext } from '../contract';

type PlanChange = Omit<NonNullable<CoachingContext['planChange']>, 'ref'>;
const evidence = (rows: readonly (readonly [label: string, value: string])[], context: readonly (readonly [label: string, value: string])[] = []): PlanChange['evidence'] => [
  ...rows.map(([label, value]) => ({ label, value, notUsedInDecision: false })),
  ...context.map(([label, value]) => ({ label, value, notUsedInDecision: true })),
];
const revert = 'Revert on the Plan screen within 7 days of applying.';

export const kcalDown: PlanChange = {
  number: 4, kind: 'kcal', state: 'proposed', title: 'Daily target 2,350 → 2,200 kcal', before: '2,350 kcal', after: '2,200 kcal',
  why: 'Your Trend Weight is falling more slowly than your goal rate, and your Expenditure Estimate moved down.',
  evidence: evidence([['Logged Days', '21 of 21'], ['Weigh-ins', '21'], ['Mean logged intake', '2,340 kcal'], ['Trend', '-0.25 kg/week (-0.3%/week)'], ['Goal rate', '-0.5%/week'], ['Expenditure Estimate', '2,658 kcal']], [['Sleep, last 7 nights', '7 h 12 min']]),
  effect: 'Brings the expected rate back to about -0.5% a week.', horizon: 'Judged at the next weekly review.', howToReverse: revert,
};
export const kcalUp: PlanChange = {
  number: 3, kind: 'kcal', state: 'proposed', title: 'Daily target 2,700 → 2,850 kcal', before: '2,700 kcal', after: '2,850 kcal',
  why: 'Your Trend Weight is nearly flat, below your goal rate of gain.',
  evidence: evidence([['Logged Days', '21 of 21'], ['Weigh-ins', '21'], ['Mean logged intake', '2,690 kcal'], ['Trend', '+0.02 kg/week (+0.0%/week)'], ['Goal rate', '+0.25%/week'], ['Expenditure Estimate', '2,664 kcal']]),
  effect: 'Brings the expected rate up to about +0.25% a week.', horizon: 'Judged at the next weekly review.', howToReverse: revert,
};
export const kcalGuardrail: PlanChange = {
  number: 7, kind: 'kcal', state: 'proposed', title: 'Daily target 1,900 → 2,100 kcal', before: '1,900 kcal', after: '2,100 kcal',
  why: 'You are losing faster than the 1.0% a week limit, so the target goes up toward your goal rate.',
  evidence: evidence([['Logged Days', '21 of 21'], ['Weigh-ins', '21'], ['Mean logged intake', '1,880 kcal'], ['Trend', '-0.98 kg/week (-1.2%/week)'], ['Goal rate', '-0.75%/week'], ['Expenditure Estimate', '2,780 kcal']]),
  effect: 'Slows the loss toward -0.75% a week.', horizon: 'Judged at the next weekly review.', howToReverse: revert,
};
export const kcalApplied: PlanChange = { ...kcalDown, state: 'applied' };

export const proteinDown: PlanChange = {
  number: 9, kind: 'protein', state: 'proposed', title: 'Protein floor 148 → 142 g', before: '148 g', after: '142 g',
  why: 'Your Trend Weight has moved 3.2 kg since the floor was set.',
  evidence: evidence([['Trend Weight when set', '82.2 kg'], ['Trend Weight now', '79.0 kg'], ['Rule', '1.8 g per kg for Fat Loss']]),
  effect: 'Keeps the floor matched to your current weight.', horizon: 'From today.', howToReverse: revert,
};
export const proteinUp: PlanChange = {
  number: 5, kind: 'protein', state: 'proposed', title: 'Protein floor 112 → 117 g', before: '112 g', after: '117 g',
  why: 'Your Trend Weight has moved 3.1 kg since the floor was set.',
  evidence: evidence([['Trend Weight when set', '70.0 kg'], ['Trend Weight now', '73.1 kg'], ['Rule', '1.6 g per kg for Muscle Gain']]),
  effect: 'Keeps the floor matched to your current weight.', horizon: 'From today.', howToReverse: revert,
};

export const deload: PlanChange = {
  number: 6, kind: 'deload', state: 'proposed', title: 'Deload for the next 4 sessions', before: 'Full working sets', after: 'Half the working sets, same loads, for 4 sessions',
  why: 'At least half of the exercises with enough history have Stalled in the last 14 days.',
  evidence: evidence([['Stalled exercises', '4 of 7'], ['Window', 'last 14 days'], ['Sessions covered', '4']], [['Sleep, last 7 nights', '6 h 41 min'], ['Resting HR against baseline', '+2 bpm']]),
  effect: 'A lighter week, after which progression resumes from your current loads.', horizon: 'The next 4 sessions.', howToReverse: 'Revert on the Plan screen to end it early.',
};
export const deloadApplied: PlanChange = { ...deload, state: 'applied' };

export const frequencyDown: PlanChange = {
  number: 8, kind: 'frequency', state: 'proposed', title: 'Weekly target 4 → 3 sessions', before: '4 sessions', after: '3 sessions',
  why: 'You completed fewer sessions than your target in each of the last 3 weeks.',
  evidence: evidence([['Completed, last 3 weeks', '3, 2, 3'], ['Target', '4']], [['Other Activity', '2 walks']]),
  effect: 'Sets a target you are already meeting. Your templates and their order stay the same.', horizon: 'Judged from the next full week.', howToReverse: revert,
};
export const frequencyUp: PlanChange = {
  number: 10, kind: 'frequency', state: 'proposed', title: 'Weekly target 3 → 4 sessions', before: '3 sessions', after: '4 sessions',
  why: 'You completed more sessions than your target in each of the last 3 weeks.',
  evidence: evidence([['Completed, last 3 weeks', '4, 4, 5'], ['Target', '3']]),
  effect: 'Matches the target to what you already do. Your templates and their order stay the same.', horizon: 'Judged from the next full week.', howToReverse: revert,
};
