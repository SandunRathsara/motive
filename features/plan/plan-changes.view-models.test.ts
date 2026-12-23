import type { PlanChangeExplanation, PlanChangeRecord } from '@/lib/contracts/plan-change';
import { PlanChangeError } from './plan-changes.core';
import { buildPlanChangeDetail, buildPlanScreen, buildRecommendation, planChangeErrorText } from './plan-changes.view-models';
import type { PlanState, PlanVersion } from './plan.schemas';
import { planDiff } from './services/plan-repository';

const at = new Date(2026, 10, 9, 12).getTime();
const state: PlanState = {
  goal: 'fatLoss', ratePreset: -0.5, kcalTarget: 2350, kcalOrigin: 'startingEstimate', proteinFloorG: 144, proteinBasisWeightKg: 80, weeklySessionTarget: 4,
  trainingProgram: { rotation: [{ id: 'a', name: 'Full Body', exercises: [{ id: 'sq', exerciseId: 'back-squat', workingSets: 3, repRange: { min: 6, max: 10 }, incrementKg: 2.5 }] }] },
};
const explanation: PlanChangeExplanation = {
  title: 'Weekly target 4 → 3 sessions', beforeText: '4 sessions a week', afterText: '3 sessions a week', why: 'You finished fewer.',
  evidence: [{ label: 'Week of Mon 2 Nov', value: '2 done, target 4' }, { label: 'Sleep', value: 'unknown', context: true }],
  effect: 'It fits.', horizon: 'From the next closed week.', howToReverse: 'Revert it.',
};
const change = (number: number, patch: Partial<PlanChangeRecord> = {}): PlanChangeRecord => ({
  number, kind: 'frequency', direction: 'down', state: 'proposed', before: 4, after: 3, snapshot: {}, createdAt: at, resolvedAt: null, appliedAt: null, supersededBy: null, ...patch,
});
const explained = (number: number, patch?: Partial<PlanChangeRecord>) => ({ change: change(number, patch), explanation });
const version = (number: number, source: PlanVersion['source'], sourceRef: number | null, snapshot: PlanState, previous: PlanState | null): PlanVersion =>
  ({ number, createdAt: at, source, sourceRef, snapshot, diff: planDiff(previous, snapshot) });

test('the card states the change, why, the effect and its horizon (PLAN-2)', () => {
  expect(buildRecommendation(explained(3))).toEqual({
    number: 3, numberText: 'Plan Change #3', title: explanation.title, beforeText: '4 sessions a week', afterText: '3 sessions a week',
    why: 'You finished fewer.', effectText: 'It fits. From the next closed week.',
  });
});

test('the explanation keeps context apart from the evidence that decided (TRN-11)', () => {
  expect(buildPlanChangeDetail({ ...explained(1), revertible: false })).toMatchObject({
    evidence: [{ label: 'Week of Mon 2 Nov', value: '2 done, target 4' }], context: [{ label: 'Sleep', value: 'unknown' }],
    pending: true, revertible: false, howToReverse: 'Revert it.', stateText: expect.stringMatching(/^Proposed on /),
  });
});

test('the Plan screen: proposed on top, diffs newest first, Revert only where allowed, the rest labelled as not applied', () => {
  const second = { ...state, weeklySessionTarget: 3 };
  const third = { ...second, kcalTarget: 2200, kcalOrigin: 'yourEdit' as const };
  const fourth = { ...third, deload: { changeNumber: 4, sessions: 3, appliedAt: at } };
  const content = buildPlanScreen({
    versions: [
      version(5, 'Revert', 4, { ...fourth, deload: null }, fourth), version(4, 'Plan Change', 4, fourth, third),
      version(3, 'Your edit', null, third, second), version(2, 'Plan Change', 1, second, state), version(1, 'Starting plan', null, state, null),
    ],
    changes: [
      explained(5), explained(4, { kind: 'deload', state: 'reverted', appliedAt: at, resolvedAt: at }),
      explained(3, { state: 'superseded', supersededBy: 'userEdit', resolvedAt: at }), explained(2, { state: 'declined', resolvedAt: at }),
      explained(1, { state: 'applied', appliedAt: at, resolvedAt: at }),
    ],
    revertible: [1], skippedCount: 1,
  })!;
  expect(content.proposed?.number).toBe(5);
  expect(content.current).toMatchObject({ label: 'Plan v5', rows: expect.arrayContaining([{ label: 'Weekly target', value: '3 sessions' }]) });
  expect(content.versions.map(({ number, sourceText, diffLines, changeNumber, revertNumber }) => [number, sourceText, diffLines, changeNumber, revertNumber])).toEqual([
    [5, 'Revert of #4', ['Deload ended early'], 4, null],
    [4, 'Plan Change #4', ['Deload for the next 3 sessions'], 4, null],
    [3, 'Your edit', [`kcal ${(2350).toLocaleString()} → ${(2200).toLocaleString()}`], null, null],
    [2, 'Plan Change #1', ['Weekly sessions 4 → 3'], 1, 1],
    [1, 'Starting plan', expect.arrayContaining(['Weekly sessions 4', 'Starter Training Program']), null, null],
  ]);
  expect(content.notApplied.map(({ number, stateText }) => [number, stateText.replace(/ on .*/, '')])).toEqual([[3, 'Replaced by a change you made'], [2, 'Not now']]);
  expect(content.skippedText).toBe('1 Plan Change couldn’t be read and was skipped.');
});

test('failures say nothing was saved', () => {
  expect(planChangeErrorText(null)).toBeUndefined();
  expect(planChangeErrorText(new Error('disk'))).toBe('Not saved. Nothing was changed. Try again.');
  expect(planChangeErrorText(new PlanChangeError('notPending'))).toMatch(/no longer current/);
  expect(planChangeErrorText(new PlanChangeError('notRevertible'))).toMatch(/no longer be reverted/);
});
