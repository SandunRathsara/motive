import type { DayIntake } from '@/lib/contracts/day-intake';
import {
  classifyDay, dampEstimate, evaluateKcalReview, evaluateProteinFloor, evidenceShortfall, expenditureEstimate, nextReviewDay, rateOfGainStatus,
  reviewWindow, sustainedUnderFloor, underFloor, type ClassifiedDay, type KcalDecision,
} from './nutrition.rules';
import type { CalorieFloor, GoalSelection } from './nutrition.types';

const intake = (kcal: number, overrides: { entryCount?: number; pendingDraftCount?: number; unknownCount?: number } = {}): DayIntake => {
  const total = { known: kcal, unknownCount: overrides.unknownCount ?? 0 };
  return { day: '2026-11-01', entryCount: overrides.entryCount ?? 1, pendingDraftCount: overrides.pendingDraftCount ?? 0, totals: { kcal: total, proteinG: total, carbsG: total, fatG: total } };
};
const november = (date: number) => `2026-11-${String(date).padStart(2, '0')}`;
const floorAt = (kcal: number): CalorieFloor => ({ kcal, reason: 'bmr', bmrKcal: kcal, sexMinimumKcal: 1500 });
const fatLoss = { goal: 'fatLoss', ratePreset: -0.5 } as const;
const muscleGain = { goal: 'muscleGain', ratePreset: 0.25 } as const;
const maintenance = { goal: 'maintenance', ratePreset: null } as const;

test.each([
  ['nothing logged', intake(0, { entryCount: 0 }), null, 'noEntries'],
  ['exactly half the target', intake(1125), null, 'logged'],
  ['just under half', intake(1124), null, 'probablyIncomplete'],
  ['a confirmed light day', intake(300), 'confirmedComplete', 'logged'],
  ['a marked full day', intake(2300), 'notFullyLogged', 'notFullyLogged'],
  ['a pending draft', intake(2300, { pendingDraftCount: 1 }), null, 'pendingReview'],
  ['only a draft', intake(0, { entryCount: 0, pendingDraftCount: 1 }), null, 'pendingReview'],
  ['a pending draft on a confirmed day', intake(2300, { pendingDraftCount: 1 }), 'confirmedComplete', 'pendingReview'],
  ['an unknown kcal item', intake(2300, { unknownCount: 1 }), null, 'unknownKcal'],
  ['an unknown kcal item on a confirmed day', intake(2300, { unknownCount: 1 }), 'confirmedComplete', 'unknownKcal'],
  ['a confirmed empty day', intake(0, { entryCount: 0 }), 'confirmedComplete', 'noEntries'],
] as const)('NUT-5 day status: %s', (_name, day, mark, expected) => {
  expect(classifyDay(day, mark, 2250)).toEqual({ status: expected, reasons: expected === 'logged' ? [] : [expected] });
});

test.each([
  ['a pending draft and an unknown kcal item', intake(300, { pendingDraftCount: 1, unknownCount: 1 }), null, ['pendingReview', 'unknownKcal']],
  ['both on a confirmed day', intake(2300, { pendingDraftCount: 1, unknownCount: 1 }), 'confirmedComplete', ['pendingReview', 'unknownKcal']],
  ['all three on a marked day', intake(2300, { pendingDraftCount: 1, unknownCount: 1 }), 'notFullyLogged', ['notFullyLogged', 'pendingReview', 'unknownKcal']],
] as const)('NUT-5 keeps every reason: %s', (_name, day, mark, reasons) => {
  expect(classifyDay(day, mark, 2250)).toEqual({ status: reasons[0], reasons });
});

describe('NUT-6 Expenditure Estimate', () => {
  const window = reviewWindow('2026-11-22');
  const estimate = (loggedDays: number, weighInDates: readonly number[], kg = (_date: number) => 80) => expenditureEstimate({
    window, referenceWeightKg: 80,
    days: Array.from({ length: 21 }, (_, index): ClassifiedDay => ({ day: november(index + 1), status: index < loggedDays ? 'logged' : 'noEntries', reasons: index < loggedDays ? [] : ['noEntries'], kcal: index < loggedDays ? 2300 : 0 })),
    weighIns: weighInDates.map((date) => ({ day: november(date), kg: kg(date) })),
  });
  const eight = [1, 2, 8, 9, 10, 11, 20, 21];

  test('the window is the 21 closed days before today', () => { expect(window).toEqual({ from: '2026-11-01', to: '2026-11-21' }); });

  test.each([
    [14, eight, []],
    [13, eight, [{ item: 'loggedDays', have: 13, need: 14 }]],
    [14, [1, 2, 8, 9, 10, 20, 21], [{ item: 'weighIns', have: 7, need: 8 }]],
    [14, [1, 8, 9, 10, 11, 12, 20, 21], [{ item: 'firstWeekWeighIns', have: 1, need: 2 }]],
    [14, [1, 7, 8, 9, 10, 11, 14, 15], [{ item: 'lastWeekWeighIns', have: 1, need: 2 }]],
    [11, [1, 2, 10, 20, 21], [{ item: 'loggedDays', have: 11, need: 14 }, { item: 'weighIns', have: 5, need: 8 }]],
    // Today's weigh-in is outside the closed-day window.
    [14, [1, 2, 8, 9, 10, 20, 21, 22], [{ item: 'weighIns', have: 7, need: 8 }]],
  ])('%i Logged Days with weigh-ins on %j', (loggedDays, dates, shortfall) => {
    const result = estimate(loggedDays, dates);
    expect(evidenceShortfall(result)).toEqual(shortfall);
    expect(result.status).toBe(shortfall.length ? 'insufficient' : 'known');
    expect(result.excluded.noEntries).toBe(21 - loggedDays);
  });

  test('a day with two reasons is counted under both, and once as not logged', () => {
    const result = expenditureEstimate({
      window, referenceWeightKg: 80, weighIns: [], days: [{ day: november(1), status: 'pendingReview', reasons: ['pendingReview', 'unknownKcal'], kcal: 2300 }],
    });
    expect(result).toMatchObject({ loggedDays: 0, excluded: { pendingReview: 1, unknownKcal: 1, noEntries: 0 } });
  });

  test('raw estimate is mean Logged Day intake minus slope × 7,700', () => {
    const result = estimate(14, Array.from({ length: 21 }, (_, index) => index + 1), (date) => 82 - 0.1 * date);
    if (result.status !== 'known') throw new Error('expected a known estimate');
    expect(result.meanIntakeKcal).toBe(2300);
    expect(result.rawKcal).toBeCloseTo(3070, 6);
    expect(result.slopeKgPerWeek).toBeCloseTo(-0.7, 9);
    expect(result.slopePctPerWeek).toBeCloseTo(-0.875, 9);
  });

  test('damping moves halfway', () => { expect(dampEstimate(2600, 2300)).toBe(2450); });
});

test.each([
  ['day 13 waits for day 14', '2026-11-14', '2026-11-01', null, '2026-11-15'],
  ['day 14 is due', '2026-11-15', '2026-11-01', null, '2026-11-15'],
  ['a late open keeps the period’s due day', '2026-11-17', '2026-11-01', null, '2026-11-15'],
  ['once run on time, the next period is due', '2026-11-17', '2026-11-01', '2026-11-15', '2026-11-22'],
  ['once run late, the next one waits 7 days', '2026-11-22', '2026-11-01', '2026-11-21', '2026-11-28'],
  ['7 days after a late one it is due', '2026-11-28', '2026-11-01', '2026-11-21', '2026-11-28'],
  ['later ones keep 7 days from the one before', '2026-11-29', '2026-11-01', '2026-11-28', '2026-12-05'],
  ['missed periods are not replayed', '2026-12-05', '2026-11-01', '2026-11-15', '2026-11-29'],
  ['a target change restarts the clock', '2026-11-22', '2026-11-20', '2026-11-15', '2026-11-27'],
  ['an edit before day 14 still waits 7 days', '2026-11-15', '2026-11-11', null, '2026-11-18'],
  ['an early edit keeps its own 7-day clock past day 14', '2026-11-15', '2026-11-03', null, '2026-11-17'],
])('NUT-7 schedule: %s', (_name, today, targetStartDay, lastReviewDay, expected) => {
  expect(nextReviewDay({ today, startedDay: '2026-11-01', targetStartDay, lastReviewDay })).toBe(expected);
});

test('NUT-10 Under-Floor needs 7 Logged Days, uses only the latest 7 and is not raised at the floor itself', () => {
  const days = (kcal: readonly number[], status: ClassifiedDay['status'] = 'logged') => kcal.map((value, index): ClassifiedDay => ({ day: november(index + 1), status, reasons: status === 'logged' ? [] : [status], kcal: value }));
  const low = Array<number>(7).fill(1754);
  expect(underFloor(days(low.slice(1)), floorAt(1755))).toEqual({ raised: false, meanIntakeKcal: null });
  expect(underFloor(days(low), floorAt(1755))).toEqual({ raised: true, meanIntakeKcal: 1754 });
  expect(underFloor(days(Array<number>(7).fill(1755)), floorAt(1755)).raised).toBe(false);
  expect(underFloor(days([3000, 3000, ...low]).reverse(), floorAt(1755)).raised).toBe(true);
  expect(underFloor(days(low, 'notFullyLogged'), floorAt(1755)).raised).toBe(false);
});

describe('NUT-7 to NUT-9 kcal review', () => {
  // At 80 kg the offsets are −440 (Fat Loss −0.5%), +220 (Muscle Gain +0.25%) and 0.
  const review = (input: Partial<Parameters<typeof evaluateKcalReview>[0]>) => evaluateKcalReview({
    smoothedKcal: 2490, slopePctPerWeek: -0.5, selection: fatLoss, referenceWeightKg: 80, currentTargetKcal: 2250, floor: floorAt(1755), underFloorRaised: false, ...input,
  });
  test.each<[string, Partial<Parameters<typeof evaluateKcalReview>[0]>, Partial<Extract<KcalDecision, { status: 'proposal' }>> | string]>([
    ['99 kcal is inside the deadband', { currentTargetKcal: 2149 }, 'deadband'],
    ['100 kcal is proposed', { currentTargetKcal: 2150 }, { after: 2050, direction: 'down', formulaKcal: 2050 }],
    ['250 kcal is not capped', { currentTargetKcal: 2300 }, { after: 2050, capApplied: false }],
    ['251 kcal is capped', { currentTargetKcal: 2301 }, { after: 2051, capApplied: true }],
    ['the cap also limits an increase', { currentTargetKcal: 1790 }, { after: 2040, direction: 'up', capApplied: true }],
    ['a result equal to the floor is not a clamp', { smoothedKcal: 2240, currentTargetKcal: 2000, floor: floorAt(1800) }, { after: 1800, floorApplied: false, rateUnreachable: false }],
    ['a fractional floor clamps up to whole kcal', { smoothedKcal: 2240, currentTargetKcal: 2000, floor: floorAt(1800.2) }, { after: 1801, floorKcal: 1801, floorApplied: true, rateUnreachable: true, suggestedSlowerPreset: -0.25 }],
    ['the floor wins over the cap', { smoothedKcal: 2140, currentTargetKcal: 1500 }, { after: 1755, direction: 'up', floorApplied: true, exceedsCap: true, capApplied: false }],
    ['a target already near the floor stays', { smoothedKcal: 2140, currentTargetKcal: 1800 }, 'floorReached'],
    ['Under-Floor blocks lowering', { underFloorRaised: true }, 'underFloor'],
    ['Under-Floor allows raising', { underFloorRaised: true, currentTargetKcal: 1900 }, { after: 2050, direction: 'up' }],
    ['exactly −1.0% is not too fast', { slopePctPerWeek: -1 }, { after: 2050, direction: 'down', guardrail: null }],
    ['too fast replaces a decrease with +100', { slopePctPerWeek: -1.01 }, { after: 2350, direction: 'up', guardrail: 'lossTooFast' }],
    ['too fast replaces no movement with +100', { slopePctPerWeek: -1.01, currentTargetKcal: 2050 }, { after: 2150, direction: 'up' }],
    ['too fast keeps a formula increase', { slopePctPerWeek: -1.01, currentTargetKcal: 1900 }, { after: 2050, direction: 'up' }],
    ['a small formula increase stays inside the deadband', { slopePctPerWeek: -1.01, currentTargetKcal: 2000 }, 'deadband'],
    ['the guardrail step still respects the floor', { slopePctPerWeek: -1.01, smoothedKcal: 1940, currentTargetKcal: 1600 }, { after: 1755, floorApplied: true, guardrail: 'lossTooFast', rateUnreachable: false }],
    ['exactly +0.5% is not too fast', { selection: muscleGain, smoothedKcal: 2630, slopePctPerWeek: 0.5, currentTargetKcal: 2850 }, 'deadband'],
    ['gaining too fast proposes −100', { selection: muscleGain, smoothedKcal: 2630, slopePctPerWeek: 0.51, currentTargetKcal: 2850 }, { after: 2750, direction: 'down', guardrail: 'gainTooFast' }],
    ['Under-Floor also blocks the gain guardrail', { selection: muscleGain, smoothedKcal: 2630, slopePctPerWeek: 0.51, currentTargetKcal: 2850, underFloorRaised: true }, 'underFloor'],
    ['Maintenance at +0.1% is steady', { selection: maintenance, smoothedKcal: 2300, slopePctPerWeek: 0.1, currentTargetKcal: 2650 }, 'maintenanceBand'],
    ['Maintenance at −0.1% is steady', { selection: maintenance, smoothedKcal: 2300, slopePctPerWeek: -0.1, currentTargetKcal: 2650 }, 'maintenanceBand'],
    ['Maintenance outside the band follows the formula', { selection: maintenance, smoothedKcal: 2300, slopePctPerWeek: 0.11, currentTargetKcal: 2650 }, { after: 2400, direction: 'down', capApplied: true }],
  ])('%s', (_name, input, expected) => {
    expect(review(input)).toMatchObject(typeof expected === 'string' ? { status: 'noChange', reason: expected } : { status: 'proposal', ...expected });
  });

  test('no proposal ever goes below the floor, past 250 kcal without the floor, inside the deadband, or against a safety rule', () => {
    const selections: GoalSelection[] = [fatLoss, { goal: 'fatLoss', ratePreset: -0.75 }, maintenance, muscleGain];
    let proposals = 0;
    for (const selection of selections) for (const floorKcal of [1500, 1755.4, 2100]) for (const underFloorRaised of [false, true])
      for (const slopePctPerWeek of [-1.5, -1, -0.3, 0, 0.3, 0.5, 0.9]) for (let smoothedKcal = 1500; smoothedKcal <= 3500; smoothedKcal += 125)
        for (let currentTargetKcal = 1450; currentTargetKcal <= 3300; currentTargetKcal += 185) {
          const result = review({ selection, floor: floorAt(floorKcal), underFloorRaised, slopePctPerWeek, smoothedKcal, currentTargetKcal });
          if (result.status !== 'proposal') continue;
          proposals += 1;
          const move = result.after - currentTargetKcal;
          const allowed = result.after >= floorKcal && Math.abs(move) >= 100 &&
            (Math.abs(move) <= 250 || (result.exceedsCap && move > 0 && result.after === Math.ceil(floorKcal))) &&
            !(underFloorRaised && move < 0) && !(result.guardrail === 'lossTooFast' && move < 0) &&
            !(result.guardrail === 'gainTooFast' && move > 0 && !result.floorApplied);
          if (!allowed) throw new Error(JSON.stringify({ selection, floorKcal, underFloorRaised, slopePctPerWeek, smoothedKcal, currentTargetKcal, result }));
        }
    expect(proposals).toBeGreaterThan(1000);
  });
});

test.each([
  ['unknown Trend Weight never triggers it', { trendWeightKg: null }, { status: 'noChange', reason: 'trendWeightUnknown' }],
  ['2.9 kg is steady', { trendWeightKg: 77.1 }, { status: 'noChange', reason: 'weightSteady' }],
  ['3 kg down', { trendWeightKg: 77 }, { status: 'proposal', after: 139, direction: 'down', factorGPerKg: 1.8 }],
  ['3 kg up', { trendWeightKg: 83 }, { status: 'proposal', after: 149, direction: 'up' }],
  ['the Goal’s factor applies', { trendWeightKg: 83, goal: 'muscleGain' as const }, { status: 'proposal', after: 133, direction: 'down', factorGPerKg: 1.6 }],
  ['a floor that already matches', { trendWeightKg: 77, currentFloorG: 139 }, { status: 'noChange', reason: 'sameFloor' }],
])('NUT-11 protein floor: %s', (_name, input, expected) => {
  expect(evaluateProteinFloor({ basisWeightKg: 80, currentFloorG: 144, goal: 'fatLoss', ...input })).toMatchObject(expected);
});

test.each<[GoalSelection, number | null, string | null]>([
  [fatLoss, -0.5, null], [maintenance, 0, null], [muscleGain, null, 'notYetAvailable'],
  [muscleGain, 0.14, 'slower'], [muscleGain, 0.15, 'onPace'], [muscleGain, 0.35, 'onPace'], [muscleGain, 0.36, 'faster'],
  [{ goal: 'muscleGain', ratePreset: 0.4 }, 0.5, 'onPace'], [{ goal: 'muscleGain', ratePreset: 0.4 }, 0.51, 'faster'],
])('NUT-3 rate of gain for %j at %s%%', (selection, observed, expected) => {
  expect(rateOfGainStatus(selection, observed)).toBe(expected);
});

test.each([
  ['no review', [], [], null],
  ['two in a row', [[22, true], [15, true]], [], true],
  ['only one', [[22, true]], [], false],
  ['cleared', [[22, false], [15, true]], [], false],
  ['damage before the pair', [[22, true], [15, true]], [8], true],
  ['damage between the pair', [[22, true], [8, true]], [15], null],
  ['damage between, latest not raised', [[22, false], [8, true]], [15], false],
  ['damage before the only readable one', [[22, true]], [15], null],
  ['damage after a raised one', [[15, true], [8, true]], [22], null],
  ['damage after one that was not raised', [[15, false], [8, true]], [22], false],
  ['two damaged after one that was not raised', [[8, false]], [15, 22], null],
  ['undated, no room for it', [[22, true], [15, true]], [null], true],
  ['undated, room between the pair', [[22, true], [8, true]], [null], null],
  ['undated, room after the latest', [[15, true], [8, true]], [null], null],
] as const)('sustained Under-Floor on 24 November: %s', (_name, reviews, unreadable, expected) => {
  expect(sustainedUnderFloor(reviews.map(([date, underFloorRaised]) => ({ dueDay: november(date), underFloorRaised })),
    unreadable.map((date) => date === null ? null : november(date)), november(24))).toBe(expected);
});
