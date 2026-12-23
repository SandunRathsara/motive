import { explainKcalChange, explainProteinChange } from './nutrition.explanations';
import type { KcalSnapshot, NutritionReview } from './nutrition.schemas';
import { excludedTexts, loggedDayContent, rateOfGainViewModel, reviewResultViewModel, shortfallText, underFloorText } from './nutrition.view-models';

const excluded = { noEntries: 0, notFullyLogged: 0, pendingReview: 0, unknownKcal: 0, probablyIncomplete: 0 };
const review: NutritionReview = {
  version: 1, dueDay: '2026-11-22', ranAt: 0, window: { from: '2026-11-01', to: '2026-11-21' }, goal: 'fatLoss', ratePreset: -0.5,
  loggedDays: 21, weighIns: 21, firstWeekWeighIns: 7, lastWeekWeighIns: 7, excluded,
  rawKcal: 2300, smoothedKcal: 2466.25, meanIntakeKcal: 2300, slopeKgPerWeek: 0, slopePctPerWeek: 0,
  floorKcal: 1755, underFloorRaised: false, underFloorMeanKcal: 2300,
  kcal: { outcome: 'proposed', number: 4, before: 2250, after: 2050, guardrail: null, rateUnreachable: false, suggestedSlowerPreset: null },
  protein: { outcome: 'weightSteady', number: null, before: 144, after: null },
};
const withKcal = (kcal: Partial<NutritionReview['kcal']>, rest: Partial<NutritionReview> = {}) =>
  reviewResultViewModel({ ...review, ...rest, kcal: { ...review.kcal, number: null, after: null, ...kcal } }, '2026-11-22');
const snapshot: KcalSnapshot = {
  version: 1, window: review.window, totalDays: 21, loggedDays: 21, weighIns: 21, meanIntakeKcal: 2300, slopeKgPerWeek: -0.98, slopePctPerWeek: -1.225,
  rawEstimateKcal: 2300, smoothedEstimateKcal: 2466.25, previousTargetKcal: 2250, proposedTargetKcal: 2050, goal: 'fatLoss', ratePreset: -0.5,
  floorKcal: 1755, floorApplied: false, capApplied: false, exceedsCap: false, guardrail: null, rateUnreachable: false, suggestedSlowerPreset: null,
};

test('a shortfall lists only what is short', () => {
  expect(shortfallText({ loggedDays: 11, weighIns: 5, firstWeekWeighIns: 2, lastWeekWeighIns: 2 })).toBe('11 of 14 Logged Days, 5 of 8 weigh-ins');
  expect(shortfallText({ loggedDays: 14, weighIns: 8, firstWeekWeighIns: 1, lastWeekWeighIns: 2 })).toBe('1 of 2 weigh-ins in the first 7 days');
  expect(shortfallText(review)).toBeNull();
  expect(excludedTexts({ ...excluded, noEntries: 2, pendingReview: 1 })).toEqual(['1 day with a meal still to review', '2 days with nothing logged']);
});

test('every no-change review states its reason', () => {
  expect(withKcal({ outcome: 'deadband' })).toMatchObject({ headline: 'No change', details: ['Change under 100 kcal.'] });
  expect(withKcal({ outcome: 'insufficientEvidence' }, { loggedDays: 12, smoothedKcal: null, excluded: { ...excluded, noEntries: 9 } })).toMatchObject({
    headline: 'No change', details: ['Insufficient: 12 of 14 Logged Days.', '9 days with nothing logged'], estimateText: null,
  });
  for (const outcome of ['maintenanceBand', 'underFloor', 'floorReached', 'suppressed'] as const) {
    const result = withKcal({ outcome });
    expect(result.headline).toBe('No change');
    expect(result.details[0]).toMatch(/\w/);
  }
});

test('a proposal shows its change, number and protein separately; an Under-Floor review carries the fixed notice', () => {
  expect(reviewResultViewModel(review, '2026-11-22')).toMatchObject({ headline: 'Proposed 2,250 → 2,050 kcal · #4', estimateText: 'Expenditure Estimate 2,466 kcal per day', underFloorText: null });
  expect(reviewResultViewModel({ ...review, underFloorRaised: true, protein: { outcome: 'held', number: null, before: 144, after: 137 } }, '2026-11-22')).toMatchObject({
    details: ['Protein floor held: 144 g → 137 g.'], underFloorText: underFloorText(1755),
  });
});

test('NUT-10 copy is verbatim', () => {
  expect(underFloorText(1755)).toBe("Your intake has averaged below your floor of 1,755 kcal over your last 7 Logged Days. Motive won't lower your target while this continues. If some days weren't fully logged, mark them and they'll be left out.");
});

test('rate of gain is neutral and never praise', () => {
  const at = (slopePctPerWeek: number) => ({ slopePctPerWeek, day: '2026-11-22' });
  const texts = [
    rateOfGainViewModel('onPace', at(0.25), 0.25), rateOfGainViewModel('slower', at(0.1), 0.25),
    rateOfGainViewModel('faster', at(0.7), 0.25), rateOfGainViewModel('notYetAvailable', null, 0.25),
  ];
  expect(texts.map((model) => model?.text)).toEqual(['Rate of gain: on pace', 'Rate of gain: slower than planned', 'Rate of gain: gaining faster than planned', 'Rate of gain: not yet available']);
  expect(texts[2]?.detail).toMatch(/^\+0\.70% per week at your review on .+\. Planned \+0\.25%\.$/);
  expect(texts[3]?.detail).toBeNull();
  expect(JSON.stringify(texts)).not.toMatch(/great|good|well done|nice|!/i);
  expect(rateOfGainViewModel(null, null, -0.5)).toBeNull();
});

test.each([
  ['logged', null, ['Mark not fully logged']],
  ['noEntries', null, ['Mark not fully logged']],
  ['notFullyLogged', 'notFullyLogged', ['Undo not fully logged']],
  ['probablyIncomplete', null, ['Confirm day complete', 'Mark not fully logged']],
  ['logged', 'confirmedComplete', ['Undo confirmed complete', 'Mark not fully logged']],
  ['pendingReview', null, ['Mark not fully logged']],
  ['unknownKcal', 'confirmedComplete', ['Undo confirmed complete', 'Mark not fully logged']],
] as const)('a %s day marked %s offers %j', (status, mark, labels) => {
  expect(loggedDayContent(status, mark).actions.map(({ label }) => label)).toEqual(labels);
});

test.each(['logged', 'noEntries', 'probablyIncomplete'] as const)('today is never a Logged Day yet (%s)', (status) => {
  expect(loggedDayContent(status, null, true)).toMatchObject({ statusText: 'Not a Logged Day yet', actions: [{ label: 'Mark not fully logged' }] });
  expect(loggedDayContent('pendingReview', null, true).statusText).toBe('Meal to review');
});

test('a day with two reasons shows both', () => {
  const both = loggedDayContent('pendingReview', null, false, ['unknownKcal']);
  expect(both.statusText).toBe('Meal to review · Unknown kcal');
  expect(both.detail).toBe('This day isn’t counted until every meal is reviewed. An item’s kcal is unknown, so this day is left out of your estimate.');
  expect(loggedDayContent('pendingReview', null, true, ['unknownKcal']).statusText).toBe('Meal to review · Unknown kcal');
});

test('the kcal explanation is built from the frozen snapshot, with one sentence per flag', () => {
  const plain = explainKcalChange({ snapshot });
  expect(plain).toMatchObject({ title: 'kcal target 2,250 → 2,050', beforeText: '2,250 kcal', afterText: '2,050 kcal', horizon: 'Judged at the next review in 7 days.' });
  expect(plain.evidence).toContainEqual({ label: 'Logged Days', value: '21 of 21' });
  expect(plain.evidence).toContainEqual({ label: 'Expenditure Estimate used', value: '2,466 kcal' });
  expect(explainKcalChange({ snapshot: { ...snapshot, proposedTargetKcal: 2350, guardrail: 'lossTooFast' } }).why).toContain('losing faster than 1%');
  expect(explainKcalChange({ snapshot: { ...snapshot, guardrail: 'gainTooFast' } }).why).toContain('gaining faster than planned');
  expect(explainKcalChange({ snapshot: { ...snapshot, capApplied: true } }).why).toContain('250 kcal at a time');
  expect(explainKcalChange({ snapshot: { ...snapshot, floorApplied: true, rateUnreachable: true, suggestedSlowerPreset: -0.25 } }).why)
    .toMatch(/stops at your floor of 1,755 kcal.*isn’t reachable at your floor\. Try a slower preset, −0\.25% per week/);
});

test('the protein explanation gives the weight move and the factor', () => {
  const result = explainProteinChange({ snapshot: { version: 1, trendWeightThenKg: 80, trendWeightNowKg: 76, changeKg: -4, factorGPerKg: 1.8, goal: 'fatLoss', previousFloorG: 144, proposedFloorG: 137, weighInsLast7Days: 7 } });
  expect(result).toMatchObject({ title: 'Protein floor 144 → 137 g', beforeText: '144 g', afterText: '137 g' });
  expect(result.evidence).toContainEqual({ label: 'Change', value: '−4.0 kg' });
});
